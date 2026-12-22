import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sendClosetToCart } from '../src/features/closet/utils/sendClosetToCart';
import { computeHiddenMaterialDefaultsPatch } from '../src/composables/useMaterialHelpers';
import ClosetService from '../src/services/ClosetService';
import type { ClosetCatalogCategory } from '../src/features/closet/domain/closetCatalogs';
import type { Tower } from '../src/features/closet/domain/types/tower';

vi.mock('../src/services/ClosetService', () => ({
  default: {
    getCabinetPrice: vi.fn(),
    getCustomPartPrice: vi.fn(),
    getCartSnapshot: vi.fn(),
    saveCartSnapshot: vi.fn(),
  },
}));

const roomComponents = {
  box_materials: [{ id: 1, title: 'White Plywood' }],
  door_types: [
    { id: 4, title: 'Slab' },
    { id: 7, title: 'Glass Doors' },
  ],
  door_finish_materials: [
    { id: 1, title: 'Melamine', door_type_id: 4 },
    { id: 15, title: 'Aluminum Glass Door', door_type_id: 7 },
  ],
  door_finish_material_colors: [
    { id: 1177, color: 'White Melamine', title: 'White Melamine', has_grain: 0, door_finish_material_id: 1 },
    { id: 2201, color: 'Black Frame', title: 'Black Frame', has_grain: 0, door_finish_material_id: 15 },
  ],
  grains: [
    { id: 1, title: 'N/A' },
    { id: 2, title: 'Vertical' },
  ],
  drawer_types: [{ id: 2, title: 'Blum Undermount Melamine' }],
  drawer_materials: [{ id: 1, title: 'White Melamine', drawer_type_id: 2 }],
};

const catalogCategories: ClosetCatalogCategory[] = [
  {
    doorMode: 'without_doors',
    categoryCode: 'CAS',
    categoryName: 'Shelves',
    catalogs: [
      {
        catalogId: 501,
        code: 'CAS3084',
        minW: 12,
        maxW: 36,
        minD: 12,
        maxD: 24,
        minH: 60,
        maxH: 96,
        has_closet_rod: 0,
        cabinets: [
          {
            id: 7001,
            code: 'CAS308423',
            width: 30,
            height: 84,
            depth: 23,
            minW: 12,
            maxW: 36,
            minH: 60,
            maxH: 96,
            minD: 12,
            maxD: 24,
            boxOptions: [2],
            numberOfShelves: 5,
            numOfDrawers: 0,
            numOfRollouts: 0,
            basePrice: '100',
          },
        ],
      },
    ],
  },
  {
    doorMode: 'with_doors',
    categoryCode: 'CAS',
    categoryName: 'Shelves',
    catalogs: [
      {
        catalogId: 502,
        code: 'CASD3084',
        minW: 12,
        maxW: 36,
        minD: 12,
        maxD: 24,
        minH: 60,
        maxH: 96,
        has_closet_rod: 0,
        cabinets: [
          {
            id: 7002,
            code: 'CASD308423',
            width: 30,
            height: 84,
            depth: 23,
            minW: 12,
            maxW: 36,
            minH: 60,
            maxH: 96,
            minD: 12,
            maxD: 24,
            boxOptions: [2],
            numberOfShelves: 5,
            numOfDrawers: 0,
            numOfRollouts: 0,
            basePrice: '200',
            twoDoors: 1,
          },
        ],
      },
    ],
  },
];

describe('sendClosetToCart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a new order, creates Regular and Glass Door rooms with valid materials, and imports priced items into cart', async () => {
    const towers: Tower[] = [
      {
        id: 't-open',
        label: 'Shelves 1',
        wallId: 'wall-1',
        width: 30,
        height: 84,
        depth: 23,
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        catalogId: 501,
        cabinetId: 7001,
        cabinetCode: 'CAS308423',
        isGlassDoor: false,
        accessories: [],
      },
      {
        id: 't-glass',
        label: 'Glass Shelves 2',
        wallId: 'wall-1',
        width: 30,
        height: 84,
        depth: 23,
        doorMode: 'with_doors',
        categoryCode: 'CAS',
        catalogId: 502,
        cabinetId: 7002,
        cabinetCode: 'CASD308423',
        isGlassDoor: true,
        accessories: [],
      },
      {
        id: 't-panel',
        label: 'Panel 1',
        partType: 'Panel',
        wallId: 'wall-1',
        width: 1,
        height: 84,
        depth: 15,
        doorMode: 'without_doors',
        accessories: [],
      } as any,
    ];

    const baseMaterials: any = {
      box_materials: roomComponents.box_materials[0],
      glass_door_materials: roomComponents.door_finish_materials[1],
      glass_or_mirror: { id: 1, key: 'glass', title: 'Glass' },
      glass_mirror_type: { id: 1, key: 'clear', title: 'Clear' },
      glass_door_material_colors: roomComponents.door_finish_material_colors[1],
      glass_door_grain: roomComponents.grains[0],
      custom_part_material: { id: 10, material_id: 10, title: 'Finsa', no_grain_max_w: 48, no_grain_max_h: 96 },
      custom_part_material_color: { id: 90, color: 'Biscuit', title: 'Biscuit', has_grain: 0 },
      custom_part_grain: { id: 'na', value: 'na', title: 'N/A' },
    };

    const patch = computeHiddenMaterialDefaultsPatch(baseMaterials, towers, roomComponents, catalogCategories);
    const resolvedMaterials = { ...baseMaterials, ...patch };

    vi.mocked(ClosetService.getCabinetPrice)
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CAS308423', new_cabinet_price: '250.00' }] })
      .mockResolvedValueOnce({ auto_pricing: [{ code: 'CASD308423', new_cabinet_price: '420.00' }] });

    vi.mocked(ClosetService.getCustomPartPrice).mockResolvedValueOnce({
      part_prices: { final_price: '80.00', parts_title: 'Panel', material_title: 'Finsa', part_material_color: 'Biscuit' },
    });

    vi.mocked(ClosetService.getCartSnapshot).mockResolvedValueOnce({
      cart: [{ id: 1, orderId: 'old-order', roomId: 'old-room', price: 99, quantity: 1 }],
      orders: { 'old-order': { id: 'old-order', name: 'Old Order', rooms: {} } },
      currentOrderId: 'old-order',
      selectedRoomId: 'old-room',
    });

    vi.mocked(ClosetService.saveCartSnapshot).mockResolvedValueOnce({ success: true });

    const result = await sendClosetToCart({
      closetId: '42',
      orderName: 'Master Walk-In',
      roomName: 'Master Walk-In',
      closetName: 'Master Walk-In',
      towers,
      materials: resolvedMaterials,
      catalogCategories,
      customParts: [{ id: 3, title: 'Panel', has_width: 1, has_height: 1, has_depth: 1 }],
    });

    expect(result.roomCount).toBe(2);
    expect(result.itemCount).toBe(3);
    expect(result.totalPrice).toBe(750);
    expect(result.orderId).not.toBe('old-order');

    const savedPayload = vi.mocked(ClosetService.saveCartSnapshot).mock.calls[0][0];
    expect(savedPayload.currentOrderId).toBe(result.orderId);
    expect(Object.keys(savedPayload.orders)).toContain('old-order');
    expect(Object.keys(savedPayload.orders)).toContain(result.orderId);

    const newOrder = savedPayload.orders[result.orderId];
    expect(newOrder.name).toBe('Master Walk-In');
    const rooms = Object.values(newOrder.rooms) as any[];
    expect(rooms).toHaveLength(2);

    const regularRoom = rooms.find((r) => r.name === 'Master Walk-In - Regular Cabinets');
    const glassRoom = rooms.find((r) => r.name === 'Master Walk-In - Glass Door Cabinets');
    expect(regularRoom).toBeTruthy();
    expect(glassRoom).toBeTruthy();

    // Regular room receives Slab + Melamine (NOT Glass Doors), and nulls out glass_* fields
    expect(regularRoom.materials.door_types?.title).toBe('Slab');
    expect(regularRoom.materials.door_finish_materials?.title).toBe('Melamine');
    expect(regularRoom.materials.glass_or_mirror).toBeNull();
    expect(regularRoom.materials.glass_mirror_type).toBeNull();

    // Glass room receives Glass Doors + glass door material/color/grain + glass/mirror
    expect(glassRoom.materials.door_types?.title).toBe('Glass Doors');
    expect(glassRoom.materials.door_finish_materials?.title).toBe('Aluminum Glass Door');
    expect(glassRoom.materials.glass_or_mirror?.title).toBe('Glass');
    expect(glassRoom.materials.glass_mirror_type?.title).toBe('Clear');
    expect(glassRoom.materials.grains?.title).toBe('N/A');

    // Open shelf pricing call used Slab door_type_id (4), glass cabinet used Glass Doors door_type_id (7)
    expect(vi.mocked(ClosetService.getCabinetPrice).mock.calls[0][1].door_type_id).toBe(4);
    expect(vi.mocked(ClosetService.getCabinetPrice).mock.calls[1][1].door_type_id).toBe(7);

    // Cart preserves old item and imports all 3 new items stamped with new orderId & respective roomIds
    expect(savedPayload.cart).toHaveLength(4);
    const newCartItems = savedPayload.cart.filter((i: any) => i.orderId === result.orderId);
    expect(newCartItems).toHaveLength(3);
    expect(newCartItems.filter((i: any) => i.roomId === regularRoom.id)).toHaveLength(2);
    expect(newCartItems.filter((i: any) => i.roomId === glassRoom.id)).toHaveLength(1);
  });

  it('produces a plain JSON-serializable orders object even when /cartGet returns orders: []', async () => {
    const towers: Tower[] = [
      {
        id: 't-open',
        label: 'Shelves 1',
        wallId: 'wall-1',
        width: 30,
        height: 84,
        depth: 23,
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        catalogId: 501,
        cabinetId: 7001,
        cabinetCode: 'CAS308423',
        accessories: [],
      },
    ];

    const materials = {
      box_materials: roomComponents.box_materials[0],
      door_types: roomComponents.door_types[0],
      door_finish_materials: roomComponents.door_finish_materials[0],
      door_finish_material_colors: roomComponents.door_finish_material_colors[0],
      grains: roomComponents.grains[0],
      drawer_types: roomComponents.drawer_types[0],
      drawer_materials: roomComponents.drawer_materials[0],
    };

    vi.mocked(ClosetService.getCabinetPrice).mockResolvedValueOnce({
      auto_pricing: [{ code: 'CAS308423', new_cabinet_price: '300.00' }],
    });
    vi.mocked(ClosetService.getCartSnapshot).mockResolvedValueOnce({
      cart: [],
      orders: [],
      currentOrderId: null,
      selectedRoomId: null,
    });
    vi.mocked(ClosetService.saveCartSnapshot).mockResolvedValueOnce({ success: true });

    const result = await sendClosetToCart({
      orderName: 'Array Regression Order',
      roomName: 'Array Regression Room',
      closetName: 'Array Regression Order',
      towers,
      materials,
      catalogCategories,
      customParts: [],
    });

    const savedPayload = vi.mocked(ClosetService.saveCartSnapshot).mock.calls[0][0];
    expect(Array.isArray(savedPayload.orders)).toBe(false);

    const serialized = JSON.parse(JSON.stringify(savedPayload));
    expect(serialized.orders[result.orderId]).toBeTruthy();
    expect(serialized.orders[result.orderId].name).toBe('Array Regression Order');
    const savedRooms = Object.values(serialized.orders[result.orderId].rooms) as any[];
    expect(savedRooms).toHaveLength(1);
    expect(savedRooms[0].name).toBe('Array Regression Room');
  });

  it('updates an existing imported Sierra order in place when targetOrderId is provided', async () => {
    const towers: Tower[] = [
      {
        id: 't-open',
        label: 'Shelves 1',
        wallId: 'wall-1',
        width: 30,
        height: 84,
        depth: 23,
        doorMode: 'without_doors',
        categoryCode: 'CAS',
        catalogId: 501,
        cabinetId: 7001,
        cabinetCode: 'CAS308423',
        accessories: [],
      },
    ];

    const materials = {
      box_materials: roomComponents.box_materials[0],
      door_types: roomComponents.door_types[0],
      door_finish_materials: roomComponents.door_finish_materials[0],
      door_finish_material_colors: roomComponents.door_finish_material_colors[0],
      grains: roomComponents.grains[0],
      drawer_types: roomComponents.drawer_types[0],
      drawer_materials: roomComponents.drawer_materials[0],
    };

    vi.mocked(ClosetService.getCabinetPrice).mockResolvedValueOnce({
      auto_pricing: [{ code: 'CAS308423', new_cabinet_price: '325.00' }],
    });
    vi.mocked(ClosetService.getCartSnapshot).mockResolvedValueOnce({
      cart: [
        { id: 101, orderId: '6f6f4158-existing', roomId: 'room-prev', source: 'closet-designer', price: 200, quantity: 1 },
        { id: 102, orderId: 'other-order', roomId: 'room-other', source: 'closet-designer', price: 400, quantity: 1 },
      ],
      orders: {
        '6f6f4158-existing': {
          id: '6f6f4158-existing',
          name: 'Custom part',
          source: 'closet-designer',
          closetId: 'closet-42',
          createdAt: '2026-12-21T17:38:36.000Z',
          rooms: { 'room-prev': { id: 'room-prev', name: 'Custom part', source: 'closet-designer', materials: {} } },
        },
        'other-order': {
          id: 'other-order',
          name: 'Test Glass Door',
          source: 'closet-designer',
          closetId: 'closet-99',
          rooms: { 'room-other': { id: 'room-other', name: 'Test Glass Door', source: 'closet-designer', materials: {} } },
        },
      },
      currentOrderId: '6f6f4158-existing',
      selectedRoomId: 'room-prev',
    });
    vi.mocked(ClosetService.saveCartSnapshot).mockResolvedValueOnce({ success: true });

    const result = await sendClosetToCart({
      closetId: 'closet-42',
      targetOrderId: '6f6f4158-existing',
      orderName: 'Custom part',
      roomName: 'Custom part',
      closetName: 'Custom part',
      towers,
      materials,
      catalogCategories,
      customParts: [],
    });

    expect(result.wasUpdate).toBe(true);
    expect(result.orderId).toBe('6f6f4158-existing');
    expect(result.totalPrice).toBe(325);

    const savedPayload = vi.mocked(ClosetService.saveCartSnapshot).mock.calls[0][0];
    expect(Object.keys(savedPayload.orders)).toEqual(['6f6f4158-existing', 'other-order']);
    expect(savedPayload.cart.filter((i: any) => i.orderId === '6f6f4158-existing')).toHaveLength(1);
    expect(savedPayload.cart.find((i: any) => i.id === 101)).toBeUndefined();
    expect(savedPayload.cart.find((i: any) => i.id === 102)).toBeDefined();
  });
});
