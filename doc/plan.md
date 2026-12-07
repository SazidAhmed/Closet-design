# Closet Review UI — Action Buttons & Closet Details PDF Plan

## Overview

Update the Closet Review UI (`src/features/closet/views/ReviewPage.vue`) so that underneath the material selection form, three action buttons replace the single `"Proceed to Order"` button:

1. **Closet Details** — Generates and downloads a PDF listing all items in the closet (starting with **Cabinets**, followed by **Custom Parts**), modeled after the Sierra app (`Dia-Website`) order summary format, **without any pricing**.
2. **Generate Drawings** — Placeholder button for future 3D PDF drawing generation (specification/examples to be provided later).
3. **Send to Cart** — Placeholder button for future Sierra app cart integration.

All three buttons remain **disabled** until every required material selection dropdown is completed (`isFormValid === true`).

---

## 1. UI & Gating (`ReviewPage.vue` & `FooterBar.vue`)

* **File:** `src/features/closet/views/ReviewPage.vue`
* Replace the existing `"Proceed to Order"` button underneath `<MaterialSelectionForm />` with a 3-button action bar:
  * **Closet Details** (`@click="handleDownloadClosetDetailsPdf"`)
  * **Generate Drawings** (`@click="handleGenerateDrawings"`, placeholder toast/handler for now)
  * **Send to Cart** (`@click="handleSendToCart"`, placeholder toast/handler for now)
* Bind `:disabled="!isFormValid"` (and apply disabled cursor/opacity styling + early-return guard inside each click handler) so none of the three buttons are active until `validateFormCompleteness(closet.materials, closet.towers)` returns `true`.
* In `onMounted`, ensure `closet.loadCatalogs()` is awaited alongside `closet.loadRoomComponents()` and `closet.loadCustomPartMaterials()` so full catalog/cabinet metadata (including `description`) is loaded before generating the PDF.
* Save current design (`closet.syncCurrentCloset()` / `handleSaveDesign()`) before exporting if desired, or keep `TopToolbar` save/auto-save intact.
* **FooterBar (`src/components/FooterBar.vue`):** Decide whether to hide the duplicate right-side `"Proceed to Order"` forward button on `ReviewPage.vue` (via an optional `showForward?: boolean` prop, keeping `"Back to Build Closet"`), or repurpose it as `"Save Design"`.

---

## 2. Cabinet Description Preservation (`closetCatalogs.ts` & `closetApi.ts`)

* **Files:**
  * `src/features/closet/domain/closetCatalogs.ts` (`ClosetCabinetEntry`, `loadCatalogCategories`)
  * `src/features/closet/api/closetApi.ts` (`mapCabinet`)
* Add optional `description?: string` to `ClosetCabinetEntry` and map `description: raw.description ? String(raw.description) : undefined` in `closetApi.ts` `mapCabinet()` (matching `closetCatalogs.ts`, which already preserves raw API fields via `...raw`).
* Note: Backend `ClosetCatalogController::catalogCategories` already returns `cabinets` directly from `DB::table('cabinets')`, which includes `code` and `description`.

---

## 3. Closet Details Data Mapper (`src/features/closet/domain/closetDetailsReport.ts`)

Create a pure, unit-testable helper `buildClosetDetailsReport(state)` that builds structured report data with **no pricing**:

* **Header Metadata:**
  * Closet / Order Name (`currentClosetName || 'Closet Order'`)
  * Order ID (`currentClosetId || 'new-order'`)
  * Generated timestamp
* **Selected Materials Summary (optional / Sierra parity):**
  * Maps active material selections (`Box Material`, `Box Material Color`, `Door Type`, `Door Material`, `Door Color`, `Door Grain`, `Glass Door Material`, `Glass or Mirror`, `Glass Door Color`, `Drawer Type`, `Drawer Material`, `Closet Rod`, `Custom Parts Material`, `Custom Parts Material Color`, `Custom Parts Grain`).
* **Cabinets List (First Section):**
  * Filter `towers` where `!t.partType || t.partType.toLowerCase() === 'cabinet'`.
  * For each cabinet tower:
    * Look up matching `ClosetCabinetEntry` in `catalogCategories` by `tower.cabinetId` / `tower.cabinetCode`.
    * **Code:** `tower.cabinetCode` (e.g. `CAS128423`).
    * **Description:** Cabinet DB `description` (e.g. `1 Door, 1 Fixed & 6 Adj Shelves`) plus key configuration details when applicable:
      * Dimensions (`W × H × D`)
      * Door mode (`With Doors` / `Without Doors`), `1 Box` / `2 Boxes` (for `without_doors`), `Left Hinge` / `Right Hinge` / `2 Doors` (for `with_doors`), `Glass Door` (if `isGlassDoor`)
      * Corner / Blind info (`Blind Left/Right`, `Bridge` dimensions)
    * If the tower is a corner cabinet with a `bridgeCabinetCode`, include the bridge piece (`bridgeCabinetCode` + bridge dimensions/description).
  * Group identical items (same code + description + specs) to aggregate **Quantity**, or list each item with `Qty = 1`.
* **Custom Parts List (Second Section):**
  * Filter `towers` where `t.partType && t.partType.toLowerCase() !== 'cabinet'` (e.g. `Panel`, `Filler`, `Toe Kick`, `L Shape Vertical`, `L Shape Horizontal`, etc.).
  * For each custom part:
    * **Code / Part Name:** Normalized part title (e.g., `Panel`, `Filler`, `Toe Kick`, `L Shape Vertical`, `L Shape Horizontal`).
    * **Description:** Dimensions (`W × H × D`), orientation / attached tower label if applicable, plus selected Custom Parts Material, Color, and Grain.
  * Group identical custom parts (same part name + description) to aggregate **Quantity**.

---

## 4. Closet Details PDF Generator (`src/features/closet/utils/generateClosetDetailsPdf.ts`)

* **Dependencies:** Install `jspdf` and `jspdf-autotable` in `H:\Vue\Closet`.
  * *Why `jspdf` + `jspdf-autotable` instead of `html2canvas`?* `Closet` uses Tailwind CSS v4 (`oklch()` colors), which causes parsing errors in `html2canvas`. Direct vector PDF generation with `jspdf` + `jspdf-autotable` produces crisp, selectable text, reliable multi-page pagination, and instant file downloads.
* **PDF Layout (No Pricing Columns):**
  * Document title: **Closet Details**
  * Closet Name, Order ID, and Generated Date
  * *(If enabled)* **Materials** table (`Material Type | Selection`)
  * **Cabinets** table (`Qty | Item Code | Description`) — shown first
  * **Custom Parts** table (`Qty | Part | Description`) — shown second
  * Trigger browser download as `<closet-name>-closet-details.pdf` (sanitized filename).

---

## 5. Verification Plan

1. **Unit Tests (`tests/`):**
   * Test `buildClosetDetailsReport()` for:
     * Ordering (**Cabinets** first, **Custom Parts** second).
     * Resolving cabinet `code` and `description` from `catalogCategories` (including corner bridge cabinets and custom parts).
     * Aggregating quantities for identical items.
     * Confirming zero pricing fields exist anywhere in the report output.
   * Test `generateClosetDetailsPdf()` executes cleanly without throwing on sample designs (cabinets only, custom parts only, mixed design).
2. **UI & Build Verification:**
   * Verify all 3 buttons are disabled when any required material dropdown is unselected, and enabled once `isFormValid` is `true`.
   * Run `npx vitest run` and `npx vite build` to verify tests and production bundle pass.

---

## Open Decisions

1. **FooterBar button on `ReviewPage.vue`:** Hide the right-side `"Proceed to Order"` button on the Review page (leaving `"Back to Build Closet"`), or repurpose it as `"Save Design"`?
2. **Materials summary table in the PDF:** Include the selected Materials table above Cabinets & Custom Parts (matching Sierra's order summary without prices), or include only the **Cabinets** and **Custom Parts** lists?
