# Send to Cart — Closet App to Sierra Cabinets App Integration Plan

## Goal

When the customer clicks **Send to Cart** on the Closet Review UI (`src/features/closet/views/ReviewPage.vue`), transfer the Closet design into the Sierra Cabinets app (`Dia-Website`) by:

1. **Creating a new order** in Sierra (`orders[newOrderId]`) instead of merging into an existing active order.
2. **Creating a room** inside that order with its **room name** (`orders[newOrderId].rooms[newRoomId]`).
3. **Inserting all Closet materials** (both customer-selected and hidden background defaults) into `room.materials`.
4. **Pricing every cabinet and custom part** via the Sierra backend pricing APIs and **adding all priced items to the Sierra cart** (`cart`).
5. **Persisting the snapshot** to `Dia-Backend` (`/api/cartSave`) and redirecting the user to the Sierra Cabinets app.

---

## Architecture: Cross-App Transfer via `Dia-Backend`

The Closet app (`localhost:5175`) and Sierra Cabinets app (`localhost:5173`) run on separate origins and do not share `localStorage`. Both apps authenticate with the same Sanctum Bearer token against `Dia-Backend` and share the user's cart session via:

* `GET /api/cartGet` (`CartController::getCart`) — returns `{ cart, orders, currentOrderId, selectedRoomId, selectedCatalog, selectedSearchType }`
* `POST /api/cartSave` (`CartController::saveCart`) — persists the updated session snapshot to `users.cart_data`

When `Dia-Website` loads, `App.vue` calls `cartStore.fetchCartFromServer()`, which restores `featureStore.orders`, `featureStore.currentOrderId`, `entityStore.selectedRoomId`, and `cartStore.cart` directly from the server snapshot.

---

## Step-by-Step Implementation Plan

### 1. Order Name & Room Name in Closet Review UI (`src/features/closet/views/ReviewPage.vue`)

* **Order Name:** Comes from the Closet order header (`displayName`, editable with the pencil button).
* **Room Name:** Add an editable Room Name on the room tab pill (matching Sierra's `/room/{id}/edit` layout), defaulting to the Closet Name (or `"Closet"`).
* Pass both `orderName` and `roomName` into `sendClosetToCart()`.

### 2. Price All Items via Sierra Backend APIs (`src/features/closet/utils/sendClosetToCart.ts`)

Before creating cart items, resolve live prices for every item in `closet.towers`:

* **Cabinets (`PUT /api/priceOfCabinets/{catalogId}`):**
  * Resolve `catalogId` and `cabinet` entry from `closet.catalogCategories`.
  * **Regular / Open cabinets (`!tower.isGlassDoor`):** send `box_material_id`, `box_material_color_id`, `door_type_id`, `door_material_id`, `door_material_color_id`, `door_grain_id`, `drawer_type_id`, `drawer_material_id` (using hidden-dropdown defaults when Door/Drawer dropdowns were hidden).
  * **Glass door cabinets (`doorMode === 'with_doors' && isGlassDoor`):** send `door_type_id = 7` (`GLASS_DOOR_TYPE_ID`), `door_material_id = glass_door_materials.id`, `door_material_color_id = glass_door_material_colors.id`, `door_grain_id = 1` (`N/A`), `glass_or_mirror`, and `glass_mirror_type`.
  * **Closet Rod:** for hanging categories (`CDH`, `CLH`, `CCH`, `CCL`, or towers with `rod` accessories), include `closet_rod_style_id` and `closet_rod_style_title`.
  * **Options & Dimensions:** pass `width_of_cabinet`, `height_of_cabinet`, `depth_of_cabinet`, `remove_doors: false`, `has_legs`, and `cabinet_option` (`Single Box` / `2 Boxes (Standard)` / `Left Hinge` / `Right Hinge`).
  * **Corner bridge pieces (`tower.isCorner`):** price `bridgeCatalogId` / `bridgeCabinetId` separately as an additional cabinet line item.
* **Custom Parts (`POST /api/priceOfParts`):**
  * Match `tower.partType` against `/customPartsList` to resolve `parts_id`.
  * Send `width`, `height`, `depth`, `parts_id`, `material_id` (`custom_part_material`), `part_material_color_id` (`custom_part_material_color`), and `part_title`.

### 3. Create New Order, Room & Room Materials (`src/features/closet/domain/sierraCartMapper.ts`)

Update `mergeClosetIntoCartSnapshot()` so it **always creates a new order**:

1. **Read current snapshot** via `GET /api/cartGet`:
   * Preserve all existing `orders` and `cart` items so existing Sierra orders (e.g., other customer projects) are never lost.
2. **Create a new order:**
   * Generate a fresh UUID `newOrderId` (`crypto.randomUUID()`).
   * Insert into `orders[newOrderId]`:
     ```js
     {
       id: newOrderId,
       name: orderName,
       rooms: {},
       series: { description: '' },
       customPart: '',
       createdAt: new Date().toISOString(),
       updatedAt: new Date().toISOString(),
       source: 'closet-designer',
     }
     ```
3. **Create the room & insert all materials into `room.materials`:**
   * Generate `newRoomId = 'room-' + Date.now()` (or `'closet-' + closetId`).
   * Insert into `orders[newOrderId].rooms[newRoomId]`:
     ```js
     {
       id: newRoomId,
       name: roomName,
       materials: {
         box_materials,
         box_material_colors,
         door_types,
         door_finish_materials,
         door_finish_material_colors,
         grains,
         glass_or_mirror,
         glass_mirror_type,
         glass_door_materials,
         glass_door_material_colors,
         drawer_types,
         drawer_materials,
         closet_rod_style,
         closet_rod_style_id,
         closet_rod_style_title,
         closet_rod_style_image,
         custom_part_material,
         custom_part_material_color,
         custom_part_grain,
       },
       source: 'closet-designer',
     }
     ```
4. **Add priced items to `cart`:**
   * Tag each priced cabinet item (`type: 'cabinet'`) and custom part item (`type: 'custom-part'`) with `orderId: newOrderId`, `roomId: newRoomId`, unique numeric `id`, `price`, `quantity: 1`, `lineSubtotal: price`, `roomMaterials`, and `source: 'closet-designer'`.
   * Append to `existingCart`.
5. **Set active Sierra selection & save:**
   * Set `currentOrderId = newOrderId` and `selectedRoomId = newRoomId`.
   * Persist via `POST /api/cartSave`.

### 4. Redirect & Sync in Sierra Cabinets App (`Dia-Website`)

* After `saveCurrentClosetExplicitly()` and `/api/cartSave` succeed, show a confirmation toast (`Sent X items ($Y.YY) to Sierra Cart`) and redirect to `${SIERRA_APP_URL}/cart` (or `/room/${newOrderId}`).
* `Dia-Website` loads fresh, calls `cartStore.fetchCartFromServer()`, restores `newOrderId` + `newRoomId` + `room.materials` + all cart items, and displays them in Cart & Checkout.
* Keep the `Dia-Website` `cartStore.js` safeguard (`item.source !== 'closet-designer'` when merging `localOnlyItems`) so stale `localStorage` entries never override server-created Closet items.

---

## Files Involved

* `H:\Vue\Closet\src\features\closet\domain\sierraCartMapper.ts` — update `mergeClosetIntoCartSnapshot()` to always create a new order and accept separate `orderName` / `roomName`.
* `H:\Vue\Closet\src\features\closet\utils\sendClosetToCart.ts` — pass `orderName`, `roomName`, and return target URL (`/cart` or `/room/${orderId}`).
* `H:\Vue\Closet\src\features\closet\views\ReviewPage.vue` — optional editable Room Name on the room tab pill and pass `roomName` to `sendClosetToCart()`.
* `H:\Vue\Closet\tests\sierraCartMapper.test.ts` — update/add test verifying a **new order** is always created without modifying existing orders' rooms/items.
* `H:\Vue\Dia-Website\src\stores\cartStore.js` — already updated to exclude stale `closet-designer` items from `localOnlyItems` merge.

---

## Open Decisions

1. **Room Name input:** Should the room tab pill on `ReviewPage.vue` have its own inline rename (separate from Order Name), or use the Closet Name (or `"Closet"`)?
2. **Sierra landing route after Send to Cart:** Redirect to `/cart` (Cart page) or `/room/{newOrderId}` (Order/Room view)?
3. **Resending the same Closet design:** When clicking **Send to Cart** again later for the same Closet design, should it always create another brand-new order, or update the previous Closet order if one already exists?
