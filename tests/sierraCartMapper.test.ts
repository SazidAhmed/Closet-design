// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import ClosetService from '../src/services/ClosetService'
import {
  buildCabinetPricingRequest,
  buildCustomPartPricingRequest,
  buildSierraCabinetCartItem,
  buildSierraRoomMaterials,
  extractCabinetPriceFromResponse,
  extractCustomPartPriceFromResponse,
  findMatchingSierraOrder,
  mergeClosetIntoCartSnapshot,
} from '../src/features/closet/domain/sierraCartMapper'
import { sendClosetToCart } from '../src/features/closet/utils/sendClosetToCart'
import type { ClosetCatalogCategory } from '../src/features/closet/domain/closetCatalogs'
import type { Tower } from '../src/features/closet/domain/types/tower'

describe('Sierra Cart Mapper & Send to Cart', () => {
  const sampleMaterials = {
    box_materials: { id: 1, title: 'Natural Plywood' },
    box_material_colors: null,
    door_types: { id: 1, title: 'Slab' },
    door_finish_materials: { id: 1, title: 'Melamine' },
    door_finish_material_colors: { id: 1177, color: 'White Melamine', has_grain: 0 },
    grains: { id: 1, title: 'N/A' },
    glass_door_materials: { id: 57, title: 'Aluminum Glass Door' },
    glass_or_mirror: { id: 'glass', key: 'glass', title: 'Glass' },
    glass_mirror_type: { id: 'clear', key: 'clear', title: 'Clear' },
    glass_door_material_colors: { id: 874, color: '1021 Clear Anodized', has_grain: 0 },
    glass_door_grain: { id: 1, title: 'N/A' },
    drawer_types: { id: 8, title: 'Blum Undermount Melamine' },
    drawer_materials: { id: 30, title: 'White Melamine' },
    closet_rod_style: { id: 2, title: 'Matte Chrome', image: null },
    custom_part_material: { id: 21, material_id: 21, title: 'Zenit' },
    custom_part_material_color: { id: 601, color: 'Albero SM (NEW)', has_grain: 0 },
    custom_part_grain: { id: 'na', title: 'N/A', value: 'na' },
  }

  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('builds pricing payload for open/without_doors hanging cabinet with closet rod and box option', () => {
    const tower: Tower = {
      id: 't1',
      label: 'Double Hanging 1',
      doorMode: 'without_doors',
      categoryCode: 'CDH',
      categoryName: 'Double Hanging',
      catalogId: 206,
      cabinetId: 4120,
      cabinetCode: 'CDH248418',
      width: 24,
      height: 84,
      depth: 18,
      boxCount: 1,
      accessories: [{ type: 'rod', position: 'high', count: 1 }],
    }

    const req = buildCabinetPricingRequest({
      tower,
      cabinetId: 4120,
      materials: sampleMaterials,
      width: 24,
      height: 84,
      depth: 18,
    })

    expect(req.box_material_id).toBe(1)
    expect(req.door_type_id).toBe(1)
    expect(req.door_material_id).toBe(1)
    expect(req.door_material_color_id).toBe(1177)
    expect(req.door_grain_id).toBe(1)
    expect(req.drawer_type_id).toBe(8)
    expect(req.drawer_material_id).toBe(30)
    expect(req.cabinet_option).toBe('Single Box')
    expect(req.closet_rod_style_id).toBe(2)
    expect(req.remove_doors).toBe(false)
    expect(req.glass_or_mirror).toBeNull()
  })

  it('builds pricing payload for glass door cabinet using GLASS_DOOR_TYPE_ID and glass material/color', () => {
    const tower: Tower = {
      id: 't2',
      label: 'Shelves 1',
      doorMode: 'with_doors',
      categoryCode: 'CAS',
      catalogId: 190,
      cabinetId: 3665,
      cabinetCode: 'CAS158423',
      width: 15,
      height: 84,
      depth: 23,
      doorCount: 1,
      doorHinge: 'right',
      isGlassDoor: true,
      accessories: [],
    }

    const req = buildCabinetPricingRequest({
      tower,
      cabinetId: 3665,
      materials: sampleMaterials,
      width: 15,
      height: 84,
      depth: 23,
    })

    expect(req.door_type_id).toBe(7)
    expect(req.door_material_id).toBe(57)
    expect(req.door_material_color_id).toBe(874)
    expect(req.door_grain_id).toBe(1)
    expect(req.glass_or_mirror).toBe('glass')
    expect(req.glass_mirror_type).toBe('clear')
    expect(req.cabinet_option).toBe('Right Hinge')
    expect(req.closet_rod_style_id).toBeNull()

    const grainedGlassMaterials = {
      ...sampleMaterials,
      glass_door_materials: { id: 45, title: 'Shinoki Glass Door' },
      glass_door_material_colors: { id: 901, color: 'Frozen Walnut', has_grain: 1 },
      glass_door_grain: { id: 2, title: 'Vertical' },
    }
    const grainedReq = buildCabinetPricingRequest({
      tower,
      cabinetId: 3665,
      materials: grainedGlassMaterials,
      width: 15,
      height: 84,
      depth: 23,
    })
    expect(grainedReq.door_grain_id).toBe(2)

    const roomMaterials = buildSierraRoomMaterials(grainedGlassMaterials, [tower])
    expect(roomMaterials.grains).toEqual({ id: 2, title: 'Vertical' })

    const cartItem = buildSierraCabinetCartItem({
      tower,
      catalog: null,
      cabinet: {
        id: 3665,
        code: 'CAS158423',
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
      materials: grainedGlassMaterials,
      price: 500,
      width: 15,
      height: 84,
      depth: 23,
      orderId: 'ord-1',
      roomId: 'room-1',
    })
    expect(cartItem.roomMaterials.grains).toEqual({ id: 2, title: 'Vertical' })
  })

  it('extracts auto_pricing first and falls back to prices array', () => {
    expect(
      extractCabinetPriceFromResponse(
        {
          auto_pricing: [{ code: 'CAS158423', new_cabinet_price: '512.45' }],
          prices: [{ code: 'CAS158423', price: 400 }],
        },
        'CAS158423',
      ),
    ).toBe(512.45)

    expect(
      extractCabinetPriceFromResponse(
        {
          auto_pricing: [],
          prices: [{ code: 'CAS158423', price: '425.50' }],
        },
        'CAS158423',
      ),
    ).toBe(425.5)
  })

  it('builds custom part pricing request and extracts final_price', () => {
    const tower: Tower = {
      id: 'p1',
      label: 'Panel',
      partType: 'panel',
      width: 0.75,
      height: 84,
      depth: 23,
      accessories: [],
    }

    const req = buildCustomPartPricingRequest({
      tower,
      partDef: { id: 1, title: 'Panel' },
      materials: sampleMaterials,
    })

    expect(req.parts_id).toBe('1')
    expect(req.material_id).toBe('21')
    expect(req.part_material_color_id).toBe('601')
    expect(req.width).toBe('23')
    expect(req.height).toBe('84')
    expect(req.depth).toBe('0')

    expect(extractCustomPartPriceFromResponse({ part_prices: { final_price: 185 } })).toBe(185)
  })

  it('creates a new Sierra order and room while preserving existing orders and cart items', () => {
    const existingSnapshot = {
      currentOrderId: 'order-abc',
      orders: {
        'order-abc': {
          id: 'order-abc',
          name: 'Main Order',
          rooms: {
            'room-kitchen': { id: 'room-kitchen', name: 'Kitchen', materials: {} },
          },
        },
      },
      cart: [
        { id: 1001, orderId: 'order-abc', roomId: 'room-kitchen', type: 'cabinet', price: 300 },
        { id: 1002, orderId: 'order-abc', roomId: 'closet-c1', type: 'cabinet', price: 999 },
      ],
    }

    const merged = mergeClosetIntoCartSnapshot(existingSnapshot, {
      closetId: 'c1',
      orderName: 'Client Order 2026',
      roomName: 'Master Closet',
      closetName: 'Fallback Name',
      roomMaterials: { box_materials: { id: 1 } },
      items: [{ type: 'cabinet', price: 500, lineSubtotal: 500, quantity: 1 }],
    })

    expect(merged.currentOrderId).not.toBe('order-abc')
    expect(merged.selectedRoomId).toMatch(/^room-/)
    expect(merged.orders['order-abc'].rooms['room-kitchen']).toBeDefined()
    expect(merged.orders[merged.currentOrderId].name).toBe('Client Order 2026')
    expect(merged.orders[merged.currentOrderId].rooms[merged.selectedRoomId].name).toBe('Master Closet')
    expect(merged.orders[merged.currentOrderId].rooms[merged.selectedRoomId].materials).toEqual({
      box_materials: { id: 1 },
    })
    // Prior cart items are untouched; new closet item is added under the new order and room
    expect(merged.cart).toHaveLength(3)
    expect(merged.cart.filter((i) => i.orderId === 'order-abc')).toHaveLength(2)
    const newItem = merged.cart.find((i) => i.orderId === merged.currentOrderId)
    expect(newItem?.roomId).toBe(merged.selectedRoomId)
    expect(newItem?.price).toBe(500)
  })

  it('prices cabinets, corner bridge cabinets, and custom parts and persists to /cartSave', async () => {
    const catalogCategories: ClosetCatalogCategory[] = [
      {
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        cornerCatalogIds: [215],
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
            cabinets: [
              {
                id: 4090,
                code: 'CAS158415',
                description: 'Shelves',
                width: 15,
                height: 84,
                depth: 15,
                minW: 13,
                maxW: 16,
                minH: 80,
                maxH: 85,
                minD: 15,
                maxD: 16,
                boxOptions: [1, 2],
                numberOfShelves: 5,
                numOfDrawers: 0,
                numOfRollouts: 0,
                basePrice: '300',
              },
            ],
          },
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
                description: 'Bridge',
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
                basePrice: '200',
              },
            ],
          },
        ],
      },
    ]

    const towers: any[] = [
      // Unplaced legacy placeholder tower (like createDefaultTower in schema.ts) should be ignored
      {
        id: 'tower_1_legacy',
        label: 'Tower 1',
        width: 61,
        depth: 61,
        height: 213,
        accessories: [{ type: 'rod', position: 'high', count: 1 }],
      },
      {
        id: 'c1',
        label: 'Corner Shelves',
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        categoryName: 'Shelves',
        catalogId: 205,
        cabinetId: 4090,
        cabinetCode: 'CAS158415',
        width: 30,
        height: 84,
        depth: 15,
        boxCount: 2,
        isCorner: true,
        cornerBridgeWidth: 8,
        cornerBridgeDepth: 15,
        bridgeCatalogId: 215,
        bridgeCabinetId: 4100,
        bridgeCabinetCode: 'CRB088415',
        accessories: [],
      },
      {
        id: 'p1',
        label: 'Panel',
        partType: 'panel',
        width: 0.75,
        height: 84,
        depth: 15,
        accessories: [],
      },
    ]

    const cabPriceSpy = vi
      .spyOn(ClosetService, 'getCabinetPrice')
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CAS158415', new_cabinet_price: '410.00' }] })
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CRB088415', new_cabinet_price: '215.50' }] })

    const partPriceSpy = vi
      .spyOn(ClosetService, 'getCustomPartPrice')
      .mockResolvedValueOnce({ part_prices: { final_price: 95, parts_title: 'Panel', material_title: 'Zenit', part_material_color: 'Albero SM (NEW)' } })

    vi.spyOn(ClosetService, 'getCartSnapshot').mockResolvedValue({
      cart: [],
      orders: {},
      currentOrderId: null,
    })

    const saveCartSpy = vi.spyOn(ClosetService, 'saveCartSnapshot').mockResolvedValue({ success: true })

    const result = await sendClosetToCart({
      closetId: 'closet-99',
      orderName: 'Guest Order',
      roomName: 'Guest Closet',
      closetName: 'Guest Order',
      towers: towers as Tower[],
      materials: sampleMaterials,
      catalogCategories,
      customParts: [{ id: 1, title: 'Panel', has_width: 1, has_height: 1, has_depth: 1 }],
    })

    expect(cabPriceSpy).toHaveBeenCalledTimes(2)
    expect(partPriceSpy).toHaveBeenCalledTimes(1)
    expect(saveCartSpy).toHaveBeenCalledTimes(1)
    expect(result.itemCount).toBe(3)
    expect(result.totalPrice).toBe(720.5)
    expect(result.roomId).toMatch(/^room-/)

    const savedPayload = saveCartSpy.mock.calls[0]?.[0]
    expect(savedPayload?.cart).toHaveLength(3)
    expect(savedPayload?.orders[result.orderId]?.name).toBe('Guest Order')
    expect(savedPayload?.orders[result.orderId]?.rooms[result.roomId]?.name).toBe('Guest Closet')
  })

  it('caps oversized custom parts at max size and sends quantity 2 to Sierra cart', async () => {
    const customPartMaterials = [
      {
        id: 21,
        material_id: 21,
        part_id: 1,
        title: 'Zenit',
        vertical_grain: 0,
        no_grain_max_w: 48,
        no_grain_max_h: 96,
        no_grain_max_d: null,
      },
    ]

    const partPriceSpy = vi
      .spyOn(ClosetService, 'getCustomPartPrice')
      .mockResolvedValueOnce({
        part_prices: { final_price: 100, parts_title: 'Panel', material_title: 'Zenit', part_material_color: 'Albero SM (NEW)', w: 0.75, h: 96, d: 23 },
      })

    vi.spyOn(ClosetService, 'getCartSnapshot').mockResolvedValue({
      cart: [],
      orders: {},
      currentOrderId: null,
    })
    const saveCartSpy = vi.spyOn(ClosetService, 'saveCartSnapshot').mockResolvedValue({ success: true })

    const result = await sendClosetToCart({
      closetId: 'closet-over',
      orderName: 'Oversize Order',
      roomName: 'Oversize Closet',
      closetName: 'Oversize Order',
      towers: [
        {
          id: 'p_over',
          label: 'Panel 1',
          partType: 'panel',
          width: 0.75,
          height: 112,
          depth: 23,
          accessories: [],
        } as Tower,
      ],
      materials: sampleMaterials,
      catalogCategories: [],
      customParts: [{ id: 1, title: 'Panel', has_width: 1, has_height: 1, has_depth: 1 }],
      customPartMaterials,
    })

    expect(partPriceSpy).toHaveBeenCalledWith(expect.objectContaining({ width: '23', height: '96', depth: '0' }))
    expect(result.totalPrice).toBe(200)
    const savedCartItem = saveCartSpy.mock.calls[0]?.[0]?.cart?.[0]
    expect(savedCartItem?.quantity).toBe(2)
    expect(savedCartItem?.lineSubtotal).toBe(200)
    expect(savedCartItem?.dimensions?.width).toBe('23.0000')
    expect(savedCartItem?.dimensions?.height).toBe('96.0000')
    expect(savedCartItem?.dimensions?.depth).toBe('')
    expect(savedCartItem?.dimensionVisibility).toEqual({ width: true, height: true, depth: false })
  })

  it('creates 2 separate rooms (Regular Cabinets and Glass Door Cabinets) when both regular and glass door cabinets exist', async () => {
    const catalogCategories: ClosetCatalogCategory[] = [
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
                code: 'CAS308423',
                description: 'Shelves With Doors',
                width: 30,
                height: 84,
                depth: 23,
                minW: 24,
                maxW: 36,
                minH: 80,
                maxH: 85,
                minD: 23,
                maxD: 23,
                boxOptions: [2],
                numberOfShelves: 7,
                numOfDrawers: 0,
                numOfRollouts: 0,
                basePrice: '450',
              },
            ],
          },
        ],
      },
    ]

    const mixedMaterials = {
      ...sampleMaterials,
      glass_door_materials: { id: 45, title: 'Shinoki Glass Door' },
      glass_door_material_colors: { id: 901, color: 'Frozen Walnut', has_grain: 1 },
      glass_door_grain: { id: 2, title: 'Vertical' },
      glass_or_mirror: { id: 'glass', key: 'glass', title: 'Glass' },
      glass_mirror_type: { id: 'frosted', key: 'frosted', title: 'Frosted' },
    }

    vi.spyOn(ClosetService, 'getCabinetPrice')
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CAS308423', new_cabinet_price: '500.00' }] })
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CAS308423', new_cabinet_price: '400.00' }] })

    vi.spyOn(ClosetService, 'getCartSnapshot').mockResolvedValue({
      cart: [],
      orders: {},
      currentOrderId: null,
    })
    const saveCartSpy = vi.spyOn(ClosetService, 'saveCartSnapshot').mockResolvedValue({ success: true })

    const towers: Tower[] = [
      {
        id: 'glass-cab',
        label: 'Shelves 1',
        doorMode: 'with_doors',
        isGlassDoor: true,
        categoryCode: 'CAS',
        catalogId: 190,
        cabinetId: 3665,
        cabinetCode: 'CAS308423',
        width: 30,
        height: 84,
        depth: 23,
        doorCount: 2,
        accessories: [],
      },
      {
        id: 'reg-cab',
        label: 'Shelves 2',
        doorMode: 'with_doors',
        isGlassDoor: false,
        categoryCode: 'CAS',
        catalogId: 190,
        cabinetId: 3665,
        cabinetCode: 'CAS308423',
        width: 24,
        height: 84,
        depth: 23,
        doorCount: 1,
        doorHinge: 'left',
        accessories: [],
      },
    ]

    const result = await sendClosetToCart({
      closetId: 'closet-mixed',
      orderName: 'Closet Title',
      roomName: 'Closet Title',
      closetName: 'Closet Title',
      towers,
      materials: mixedMaterials,
      catalogCategories,
      customParts: [],
    })

    expect(result.roomCount).toBe(2)
    expect(result.itemCount).toBe(2)
    expect(result.totalPrice).toBe(900)

    const savedPayload = saveCartSpy.mock.calls[0]?.[0]
    const order = savedPayload?.orders?.[result.orderId]
    const roomEntries = Object.values(order?.rooms || {}) as any[]
    expect(roomEntries).toHaveLength(2)

    const regularRoom = roomEntries.find((r) => r.name === 'Closet Title - Regular Cabinets')
    const glassRoom = roomEntries.find((r) => r.name === 'Closet Title - Glass Door Cabinets')
    expect(regularRoom).toBeDefined()
    expect(glassRoom).toBeDefined()

    // Regular room has regular door materials and no glass fields
    expect(regularRoom.materials.door_types).toEqual({ id: 1, title: 'Slab' })
    expect(regularRoom.materials.door_finish_materials).toEqual({ id: 1, title: 'Melamine' })
    expect(regularRoom.materials.grains).toEqual({ id: 1, title: 'N/A' })
    expect(regularRoom.materials.glass_or_mirror).toBeNull()
    expect(regularRoom.materials.glass_door_materials).toBeNull()

    // Glass room has glass door materials mapped as door_types / door_finish_* / grains
    expect(glassRoom.materials.door_types).toEqual({ id: 7, title: 'Glass Doors' })
    expect(glassRoom.materials.door_finish_materials).toEqual({ id: 45, title: 'Shinoki Glass Door' })
    expect(glassRoom.materials.door_finish_material_colors).toEqual({ id: 901, color: 'Frozen Walnut', has_grain: 1 })
    expect(glassRoom.materials.grains).toEqual({ id: 2, title: 'Vertical' })
    expect(glassRoom.materials.glass_or_mirror).toEqual({ id: 'glass', key: 'glass', title: 'Glass' })
    expect(glassRoom.materials.glass_mirror_type).toEqual({ id: 'frosted', key: 'frosted', title: 'Frosted' })

    // Cart items are placed into their respective rooms
    const savedRegularItem = savedPayload?.cart?.find((i: any) => i.closetTowerId === 'reg-cab')
    const savedGlassItem = savedPayload?.cart?.find((i: any) => i.closetTowerId === 'glass-cab')
    expect(savedRegularItem?.orderId).toBe(result.orderId)
    expect(savedRegularItem?.roomId).toBe(regularRoom.id)
    expect(savedGlassItem?.orderId).toBe(result.orderId)
    expect(savedGlassItem?.roomId).toBe(glassRoom.id)
  })

  it('maps Panel, Filler, Toe Kick, L Shape Vertical, and converts L Shape Horizontal -> L Shape Vertical when sending to Sierra cart', async () => {
    const partPriceSpy = vi
      .spyOn(ClosetService, 'getCustomPartPrice')
      .mockResolvedValue({ part_prices: { final_price: 50, material_title: 'Zenit', part_material_color: 'Albero SM (NEW)' } })

    vi.spyOn(ClosetService, 'getCartSnapshot').mockResolvedValue({
      cart: [],
      orders: {},
      currentOrderId: null,
    })
    const saveCartSpy = vi.spyOn(ClosetService, 'saveCartSnapshot').mockResolvedValue({ success: true })

    const customParts = [
      { id: 1, title: 'Panel', has_width: 1, has_height: 1, has_depth: 0 },
      { id: 2, title: 'Filler', has_width: 1, has_height: 1, has_depth: 0 },
      { id: 3, title: 'Toe Kick', has_width: 1, has_height: 1, has_depth: 0 },
      { id: 4, title: 'L Shape Vertical', has_width: 1, has_height: 1, has_depth: 1 },
      { id: 5, title: 'L Shape Horizontal', has_width: 1, has_height: 1, has_depth: 1 },
    ]

    const towers: Tower[] = [
      { id: 'p1', label: 'Panel 4', partType: 'panel', width: 0.75, height: 84, depth: 15, accessories: [] },
      { id: 'f1', label: 'Filler 1', partType: 'filler', width: 3, height: 84, depth: 0.75, accessories: [] },
      { id: 'tk1', label: 'Toe Kick 1', partType: 'toe kick', width: 30, height: 4.5, depth: 0.75, accessories: [] },
      {
        id: 'lv1',
        label: 'L Shape Vertical 1',
        partType: 'l shape vertical',
        width: 3,
        height: 84,
        depth: 3,
        orientation: 'right',
        accessories: [],
      },
      {
        id: 'lh1',
        label: 'L Shape Horizontal 1',
        partType: 'l shape horizontal',
        width: 30,
        height: 3,
        depth: 3,
        accessories: [],
      },
    ]

    const result = await sendClosetToCart({
      closetId: 'closet-map',
      orderName: 'Mapped Order',
      roomName: 'Mapped Closet',
      closetName: 'Mapped Order',
      towers,
      materials: sampleMaterials,
      catalogCategories: [],
      customParts,
    })

    expect(result.itemCount).toBe(5)
    expect(partPriceSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ parts_id: '1', part_title: 'Panel', width: '15', height: '84', depth: '0' }),
    )
    expect(partPriceSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ parts_id: '2', part_title: 'Filler', width: '3', height: '84', depth: '0' }),
    )
    expect(partPriceSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({ parts_id: '3', part_title: 'Toe Kick', width: '4.5', height: '30', depth: '0' }),
    )
    expect(partPriceSpy).toHaveBeenNthCalledWith(
      4,
      expect.objectContaining({ parts_id: '4', part_title: 'L Shape Vertical', width: '3', height: '84', depth: '3' }),
    )
    expect(partPriceSpy).toHaveBeenNthCalledWith(
      5,
      expect.objectContaining({ parts_id: '4', part_title: 'L Shape Vertical', width: '3', height: '30', depth: '3' }),
    )

    const cart = saveCartSpy.mock.calls[0]?.[0]?.cart || []
    const panelItem = cart.find((i: any) => i.closetTowerId === 'p1')
    const fillerItem = cart.find((i: any) => i.closetTowerId === 'f1')
    const toeKickItem = cart.find((i: any) => i.closetTowerId === 'tk1')
    const lVertItem = cart.find((i: any) => i.closetTowerId === 'lv1')
    const lHorizConverted = cart.find((i: any) => i.closetTowerId === 'lh1')

    expect(panelItem?.dimensions).toEqual({ width: '15.0000', height: '84.0000', depth: '' })
    expect(panelItem?.dimensionVisibility).toEqual({ width: true, height: true, depth: false })

    expect(fillerItem?.dimensions).toEqual({ width: '3.0000', height: '84.0000', depth: '' })
    expect(fillerItem?.dimensionVisibility).toEqual({ width: true, height: true, depth: false })

    expect(toeKickItem?.dimensions).toEqual({ width: '4.5000', height: '30.0000', depth: '' })
    expect(toeKickItem?.dimensionVisibility).toEqual({ width: true, height: true, depth: false })

    expect(lVertItem?.partId).toBe(4)
    expect(lVertItem?.part?.title).toBe('L Shape Vertical')
    expect(lVertItem?.dimensions).toEqual({ width: '3.0000', height: '84.0000', depth: '3.0000' })
    expect(lVertItem?.note).toBe('')

    expect(lHorizConverted?.partId).toBe(4)
    expect(lHorizConverted?.catalogId).toBe(4)
    expect(lHorizConverted?.part?.title).toBe('L Shape Vertical')
    expect(lHorizConverted?.catalog?.title).toBe('L Shape Vertical')
    expect(lHorizConverted?.dimensions).toEqual({ width: '3.0000', height: '30.0000', depth: '3.0000' })
    expect(lHorizConverted?.dimensionVisibility).toEqual({ width: true, height: true, depth: true })
    expect(lHorizConverted?.note).toBe('')
  })

  it('finds existing closet-designer orders by closetId or name and updates them in place without affecting other orders', () => {
    const existingSnapshot = {
      currentOrderId: '6f6f4158-aaaa-bbbb-cccc-111122223333',
      orders: {
        '6f6f4158-aaaa-bbbb-cccc-111122223333': {
          id: '6f6f4158-aaaa-bbbb-cccc-111122223333',
          name: 'Custom part',
          source: 'closet-designer',
          closetId: 'closet-custom-part',
          createdAt: '2026-12-21T17:38:36.000Z',
          updatedAt: '2026-12-21T17:38:36.000Z',
          rooms: {
            'room-old-closet': { id: 'room-old-closet', name: 'Custom part', source: 'closet-designer', materials: {} },
            'room-manual-sierra': { id: 'room-manual-sierra', name: 'Kitchen Extra', materials: {} },
          },
        },
        '6315ef45-0000-1111-2222-444455556666': {
          id: '6315ef45-0000-1111-2222-444455556666',
          name: 'Test Glass Door',
          source: 'closet-designer',
          closetId: 'closet-glass',
          createdAt: '2026-12-21T17:33:39.000Z',
          rooms: {
            'room-other': { id: 'room-other', name: 'Test Glass Door', source: 'closet-designer', materials: {} },
          },
        },
        'manual-order-1': {
          id: 'manual-order-1',
          name: 'Custom part',
          rooms: { 'room-m1': { id: 'room-m1', name: 'Bath', materials: {} } },
        },
      },
      cart: [
        {
          id: 1,
          orderId: '6f6f4158-aaaa-bbbb-cccc-111122223333',
          roomId: 'room-old-closet',
          source: 'closet-designer',
          price: 100,
          quantity: 2,
        },
        {
          id: 2,
          orderId: '6f6f4158-aaaa-bbbb-cccc-111122223333',
          roomId: 'room-old-closet', // e.g. item edited in Sierra without source flag
          price: 200,
          quantity: 1,
        },
        {
          id: 3,
          orderId: '6f6f4158-aaaa-bbbb-cccc-111122223333',
          roomId: 'room-manual-sierra',
          price: 300,
          quantity: 1,
        },
        {
          id: 4,
          orderId: '6315ef45-0000-1111-2222-444455556666',
          roomId: 'room-other',
          source: 'closet-designer',
          price: 400,
          quantity: 6,
        },
      ],
    }

    // Matches by closetId
    const byId = findMatchingSierraOrder(existingSnapshot, {
      closetId: 'closet-custom-part',
      orderName: 'Renamed Custom Part',
    })
    expect(byId?.id).toBe('6f6f4158-aaaa-bbbb-cccc-111122223333')
    expect(byId?.matchType).toBe('closetId')
    expect(byId?.itemCount).toBe(4)

    // Falls back to name among closet-designer orders (ignores non-closet manual-order-1)
    const byName = findMatchingSierraOrder(existingSnapshot, {
      closetId: 'different-id',
      orderName: 'custom part',
    })
    expect(byName?.id).toBe('6f6f4158-aaaa-bbbb-cccc-111122223333')
    expect(byName?.matchType).toBe('name')

    // Updates existing order in place
    const updated = mergeClosetIntoCartSnapshot(existingSnapshot, {
      closetId: 'closet-custom-part',
      targetOrderId: '6f6f4158-aaaa-bbbb-cccc-111122223333',
      orderName: 'Custom part',
      rooms: [
        {
          key: 'regular',
          name: 'Custom part',
          roomMaterials: { box_materials: { id: 5, title: 'Updated Plywood' } },
          items: [{ type: 'custom-part', price: 150, lineSubtotal: 150, quantity: 1, source: 'closet-designer' }],
        },
      ],
    })

    expect(updated.wasUpdate).toBe(true)
    expect(updated.currentOrderId).toBe('6f6f4158-aaaa-bbbb-cccc-111122223333')
    const updatedOrder = updated.orders['6f6f4158-aaaa-bbbb-cccc-111122223333']
    expect(updatedOrder.createdAt).toBe('2026-12-21T17:38:36.000Z')
    expect(updatedOrder.rooms['room-old-closet']).toBeUndefined()
    expect(updatedOrder.rooms['room-manual-sierra']).toBeDefined()
    expect(updatedOrder.rooms[updated.selectedRoomId].materials.box_materials.title).toBe('Updated Plywood')

    // Old closet items on targetOrderId are replaced; manual room item and other orders stay intact
    expect(updated.cart.filter((i) => i.orderId === '6f6f4158-aaaa-bbbb-cccc-111122223333')).toHaveLength(2)
    expect(updated.cart.find((i) => i.id === 3)).toBeDefined()
    expect(updated.cart.find((i) => i.id === 4)).toBeDefined()
    expect(updated.cart.find((i) => i.id === 1)).toBeUndefined()
    expect(updated.cart.find((i) => i.id === 2)).toBeUndefined()
  })
})
