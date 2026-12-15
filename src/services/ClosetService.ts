import http from "../http-common";
import { type ClosetCatalogCategory, type ClosetDoorMode } from "../features/closet/domain/closetCatalogs";

export default {
  /**
   * Fetch closet catalog categories for the given door mode from the backend.
   *
   * @throws if the network request fails or the server returns a non-OK status.
   */
  async getCatalogCategories(doorMode: ClosetDoorMode): Promise<ClosetCatalogCategory[]> {
    try {
      const response = await http.get(`/closet/catalog-categories?doorMode=${doorMode}`);
      console.log(`Catalog Categories API Response (${doorMode}):`, response.data);
      return response.data as ClosetCatalogCategory[];
    } catch (error: any) {
      console.error(`Catalog Categories API Error (${doorMode}):`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Fetch custom parts list from the backend.
   *
   * @throws if the network request fails or the server returns a non-OK status.
   */
  async getCustomParts(): Promise<any[]> {
    try {
      const response = await http.get(`/customPartsList`);
      return response.data.parts || [];
    } catch (error: any) {
      console.error(`Custom Parts API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Get all closets designed by the authenticated user.
   */
  async getClosets(): Promise<any[]> {
    try {
      const response = await http.get(`/closets`);
      return response.data?.data || [];
    } catch (error: any) {
      console.error(`Get Closets API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Get a single closet design by ID.
   */
  async getClosetById(id: string): Promise<any> {
    try {
      const response = await http.get(`/closets/${id}`);
      return response.data?.data;
    } catch (error: any) {
      console.error(`Get Closet By ID API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Save (create or update) a closet design with its shelves/towers.
   */
  async saveCloset(payload: any): Promise<any> {
    try {
      const response = await http.post(`/closets`, payload);
      return response.data?.data;
    } catch (error: any) {
      console.error(`Save Closet API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Update an existing closet design (e.g. rename title).
   */
  async updateCloset(id: string, payload: Record<string, any>): Promise<any> {
    try {
      const response = await http.put(`/closets/${id}`, payload);
      return response.data?.data;
    } catch (error: any) {
      console.error(`Update Closet API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Delete a closet design by ID.
   */
  async deleteCloset(id: string): Promise<any> {
    try {
      const response = await http.delete(`/closets/${id}`);
      return response.data;
    } catch (error: any) {
      console.error(`Delete Closet API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Bulk sync all closets between frontend and backend.
   */
  async syncClosets(closets: any[]): Promise<any[]> {
    try {
      const response = await http.post(`/closets/sync`, { closets });
      return response.data?.data || [];
    } catch (error: any) {
      console.error(`Sync Closets API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Fetch room components (box materials, door types, finishes, colors, grains, drawers) from backend.
   */
  async getRoomComponents(): Promise<any> {
    try {
      const response = await http.get(`/roomComponents`);
      return response.data || {};
    } catch (error: any) {
      console.error(`Get Room Components API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Fetch part materials and colors for custom parts (defaults to Panel part_id = 1).
   */
  async getCustomPartMaterials(partId = 1): Promise<any[]> {
    try {
      const response = await http.get(`/materialsByPartId/${partId}`);
      const list = response.data?.materialsByPartId || [];
      return list.map((item: any) => ({
        id: item.material_id ?? item.id,
        material_part_id: item.id,
        material_id: item.material_id,
        part_id: item.part_id != null ? Number(item.part_id) : partId,
        part_name: item.part_name || '',
        title: item.material_name || item.material_details?.title || '',
        material_name: item.material_name || item.material_details?.title || '',
        image: item.material_details?.image || null,
        vertical_grain: Number(item.vertical_grain ?? 0),
        horizontal_grain: Number(item.horizontal_grain ?? 0),
        min_w: item.min_w != null ? Number(item.min_w) : null,
        min_h: item.min_h != null ? Number(item.min_h) : null,
        min_d: item.min_d != null ? Number(item.min_d) : null,
        no_grain_max_w: item.no_grain_max_w != null ? Number(item.no_grain_max_w) : null,
        no_grain_max_h: item.no_grain_max_h != null ? Number(item.no_grain_max_h) : null,
        no_grain_max_d: item.no_grain_max_d != null ? Number(item.no_grain_max_d) : null,
        vert_max_w: item.vert_max_w != null ? Number(item.vert_max_w) : null,
        vert_max_h: item.vert_max_h != null ? Number(item.vert_max_h) : null,
        vert_max_d: item.vert_max_d != null ? Number(item.vert_max_d) : null,
        hor_max_w: item.hor_max_w != null ? Number(item.hor_max_w) : null,
        hor_max_h: item.hor_max_h != null ? Number(item.hor_max_h) : null,
        hor_max_d: item.hor_max_d != null ? Number(item.hor_max_d) : null,
        material_colors: Array.isArray(item.material_colors)
          ? item.material_colors.map((c: any) => ({
              id: c.id,
              title: c.color,
              color: c.color,
              image: c.image || null,
              has_grain: Number(c.has_grain ?? 0),
            }))
          : [],
      }));
    } catch (error: any) {
      console.error(`Get Custom Part Materials API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Price a cabinet item via Sierra backend PUT /priceOfCabinets/{catalogId}.
   */
  async getCabinetPrice(catalogId: number, payload: Record<string, any>): Promise<any> {
    try {
      const response = await http.put(`/priceOfCabinets/${catalogId}`, payload);
      return response.data;
    } catch (error: any) {
      console.error(`Get Cabinet Price API Error (catalog ${catalogId}):`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Price a custom part item via Sierra backend POST /priceOfParts.
   */
  async getCustomPartPrice(payload: Record<string, any>): Promise<any> {
    try {
      const response = await http.post(`/priceOfParts`, payload);
      return response.data;
    } catch (error: any) {
      console.error(`Get Custom Part Price API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Fetch the authenticated user's Sierra cart snapshot (GET /cartGet).
   */
  async getCartSnapshot(): Promise<any> {
    try {
      const response = await http.get(`/cartGet`);
      return response.data?.data || {};
    } catch (error: any) {
      console.error(`Get Cart Snapshot API Error:`, error.response?.data || error.message);
      throw error;
    }
  },

  /**
   * Save the updated Sierra cart snapshot (POST /cartSave).
   */
  async saveCartSnapshot(payload: {
    cart: any[];
    orders: Record<string, any>;
    currentOrderId: string | null;
    selectedRoomId: string | null;
    selectedCatalog?: any;
    selectedSearchType?: string | null;
  }): Promise<any> {
    try {
      const response = await http.post(`/cartSave`, payload);
      return response.data;
    } catch (error: any) {
      console.error(`Save Cart Snapshot API Error:`, error.response?.data || error.message);
      throw error;
    }
  }
};
