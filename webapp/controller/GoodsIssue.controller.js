sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/ui/core/BusyIndicator"
], function (Controller, Fragment, JSONModel, Filter, FilterOperator, MessageToast, MessageBox, BusyIndicator) {
  "use strict";

  /* =========================
   * CONFIG
   * ========================= */
  const NAV_PROP = "to_Items"; // Header -> Items nav

  /* =========================
   * Helpers
   * ========================= */

  // GUID helpers
  function isValidGuid(s) {
    return typeof s === "string" &&
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(s);
  }
  function toDashedGuidIf32(s) {
    if (typeof s !== "string") return s;
    const hex32 = s.replace(/-/g, "");
    if (/^[0-9a-fA-F]{32}$/.test(hex32)) {
      return [
        hex32.substring(0, 8),
        hex32.substring(8, 12),
        hex32.substring(12, 16),
        hex32.substring(16, 20),
        hex32.substring(20)
      ].join("-");
    }
    return s;
  }

  // Date helpers → OData V2 '/Date(ms)/'
  function normalizeShortDMYorMDYToISO(str) {
    const m = String(str || "").trim().match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2})$/); // e.g., 2-10-26
    if (!m) return str;
    let d = parseInt(m[1], 10);
    let mn = parseInt(m[2], 10);
    const yyyy = 2000 + parseInt(m[3], 10); // assume 20yy
    // Assume DMY first; if invalid, flip to MDY
    const isValidDMY = d >= 1 && d <= 31 && mn >= 1 && mn <= 12;
    if (!isValidDMY) { const tmp = d; d = mn; mn = tmp; }
    const dd = String(d).padStart(2, "0");
    const mm = String(mn).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }
  function toUtcDateAny(val) {
    if (!val) return null;
    if (Object.prototype.toString.call(val) === "[object Date]" && !isNaN(val)) return val;
    let s = String(val).trim();
    if (/^\/Date\(\d+(?:[+-]\d{4})?\)\/$/.test(s)) return s;           // already literal
    if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2}$/.test(s)) s = normalizeShortDMYorMDYToISO(s);
    if (/^\d{8}$/.test(s)) { // YYYYMMDD
      const yyyy = +s.slice(0, 4), mm = +s.slice(4, 6), dd = +s.slice(6, 8);
      return new Date(Date.UTC(yyyy, mm - 1, dd, 0, 0, 0));
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) { // YYYY-MM-DD
      const [yyyy, mm, dd] = s.split("-").map(Number);
      return new Date(Date.UTC(yyyy, mm - 1, dd, 0, 0, 0));
    }
    const d = new Date(s);
    if (!isNaN(d)) return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0));
    return null;
  }
  function toODataV2DateLiteral(val) {
    if (typeof val === "string" && /^\/Date\(\d+(?:[+-]\d{4})?\)\/$/.test(val)) return val;
    const d = toUtcDateAny(val);
    if (d === null) return undefined;
    if (typeof d === "string") return d;
    return `/Date(${d.getTime()})/`;
  }

  // Decimal string (Edm.Decimal-friendly)
  function decStr(val, defaultStr = "0") {
    if (val === undefined || val === null) return defaultStr;
    const raw = String(val).trim().replace(/,/g, "");
    if (raw === "") return defaultStr;
    if (/^-?\d+(\.\d+)?$/.test(raw)) return raw;
    const n = Number(raw);
    if (!Number.isFinite(n)) return defaultStr;
    let s = n.toFixed(15);
    s = s.replace(/0+$/,"").replace(/\.$/,"");
    return (s === "" || s === "-0") ? "0" : s;
  }

  // CSV helpers
  function detectDelimiter(firstLine) {
    const comma = (firstLine.match(/,/g) || []).length;
    const semi  = (firstLine.match(/;/g) || []).length;
    return semi > comma ? ";" : ",";
  }
  function parseCsvString(text, delimiter) {
    const rows = [];
    let row = [];
    let cell = "";
    let i = 0;
    const len = text.length;
    let inQuotes = false;

    while (i < len) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
          inQuotes = false; i++; continue;
        }
        cell += ch; i++; continue;
      }
      if (ch === '"') { inQuotes = true; i++; continue; }
      if (ch === delimiter) { row.push(cell); cell = ""; i++; continue; }
      if (ch === "\r") { i++; continue; }
      if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; continue; }
      cell += ch; i++;
    }
    row.push(cell);
    rows.push(row);
    return rows;
  }
  function csvToObjects(text) {
    if (!text || typeof text !== "string") return [];
    const normalized = text.replace(/\uFEFF/g, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const firstNl = normalized.indexOf("\n");
    const firstLine = firstNl >= 0 ? normalized.slice(0, firstNl) : normalized;
    const delimiter = detectDelimiter(firstLine);
    const grid = parseCsvString(normalized, delimiter);
    if (!grid.length) return [];
    const header = grid[0].map(h => String(h || "").trim());
    const out = [];
    for (let r = 1; r < grid.length; r++) {
      const row = grid[r];
      if (!row || row.length === 0 || row.every(c => String(c || "").trim() === "")) continue;
      const obj = {};
      for (let c = 0; c < header.length; c++) {
        const key = header[c];
        if (!key) continue;
        obj[key] = row[c] !== undefined ? String(row[c]).trim() : "";
      }
      out.push(obj);
    }
    return out;
  }
  async function readCsv(file) {
    const text = await file.text();
    return csvToObjects(text);
  }
  function ciGet(obj, key) {
    if (!obj) return "";
    const found = Object.keys(obj).find(k => k && k.toLowerCase() === String(key).toLowerCase());
    return found ? obj[found] : "";
  }
  function splitQtyAndUom(s) {
    if (!s) return { qty: "", uom: "" };
    const raw = String(s).trim();
    const m = raw.match(/^(-?\d+(?:\.\d+)?)(?:\s+([A-Za-z0-9]+))?$/); // "5 EA" or "10"
    if (!m) return { qty: "", uom: "" };
    return { qty: m[1], uom: (m[2] || "").toUpperCase() };
  }

  /* =========================
   * Mapping: CSV -> Canonical
   * ========================= */

  // HEADER CSV: "Goods Issue Id", "Sales Order Id", "Posting Date", "Warehouse", "Status"
  function mapHeaderRows(rows) {
    if (!Array.isArray(rows) || !rows.length) return [];
    const out = [];
    rows.forEach(o => {
      const GiUUIDRaw = String(ciGet(o, "GiUUID") || ciGet(o, "Goods Issue Id") || "").trim();
      const GiUUID    = toDashedGuidIf32(GiUUIDRaw);
      if (!isValidGuid(GiUUID)) return; // require valid header GUID

      const PoUUIDRaw = String(ciGet(o, "PoUUID") || ciGet(o, "Sales Order Id") || "").trim();
      const PoUUID    = PoUUIDRaw ? toDashedGuidIf32(PoUUIDRaw) : "";

      const pdRaw     = String(ciGet(o, "posting_date") || ciGet(o, "Posting Date") || ciGet(o, "date") || "").trim();
      const warehouse = String(ciGet(o, "warehouse") || ciGet(o, "Warehouse") || "").trim();
      const status    = String(ciGet(o, "status") || ciGet(o, "Status") || "NEW").trim();

      out.push({ GiUUID, PoUUID, posting_date: pdRaw, warehouse, status });
    });
    return out;
  }

  // ITEMS CSV: "Goods Issue Id", "Product Id", "Quantity Issued", "Status"
  // Optional: "ItemUUID" / "Item Id"
  function mapItemRows(rows) {
    if (!Array.isArray(rows) || !rows.length) return [];
    const out = [];
    rows.forEach(o => {
      const ItemUUIDRaw = String(ciGet(o, "ItemUUID") || ciGet(o, "Item Id") || "").trim();
      const ItemUUID    = ItemUUIDRaw ? toDashedGuidIf32(ItemUUIDRaw) : "";

      const GiUUIDRaw   = String(ciGet(o, "GiUUID") || ciGet(o, "Goods Issue Id") || "").trim();
      const GiUUID      = toDashedGuidIf32(GiUUIDRaw);
      if (!isValidGuid(GiUUID)) return;

      const product_id  = String(ciGet(o, "product_id") || ciGet(o, "Product Id") || "").trim();
      if (!product_id) return;

      let qty_issued = String(ciGet(o, "qty_issued") || "").trim();
      let uom        = String(ciGet(o, "uom") || "").trim();
      const qtyCombined = String(ciGet(o, "Quantity Issued") || "").trim();
      if (!qty_issued && qtyCombined) {
        const q = splitQtyAndUom(qtyCombined);
        qty_issued = q.qty;
        if (!uom) uom = q.uom;
      }
      qty_issued = decStr(qty_issued, "0");

      const batch  = String(ciGet(o, "batch") || "").trim();
      const serial = String(ciGet(o, "serial") || "").trim();
      const status = String(ciGet(o, "status") || ciGet(o, "Status") || "NEW").trim();

      const item = { GiUUID, product_id, qty_issued, uom, batch, serial, status };
      if (ItemUUID && isValidGuid(ItemUUID)) item.ItemUUID = ItemUUID; // optional
      out.push(item);
    });
    return out;
  }

  /* =========================
   * Deep Insert (Header + Items)
   * ========================= */

  async function createGoodsIssueDeep(oModel, headerPayload, itemsPayload) {
    const poGuid = headerPayload.PoUUID ? toDashedGuidIf32(headerPayload.PoUUID) : "";
    const validPo = poGuid && isValidGuid(poGuid) ? poGuid : undefined;

    const postingDateLiteral = toODataV2DateLiteral(headerPayload.posting_date);

    const itemResults = (itemsPayload || []).map(it => {
      const item = {
        GiUUID     : it.GiUUID,                 // FK to header (provided by CSV)
        product_id : it.product_id,
        qty_issued : decStr(it.qty_issued, "0"),
        uom        : it.uom,
        batch      : it.batch,
        serial     : it.serial,
        status     : it.status || "NEW"
      };
      if (it.ItemUUID && isValidGuid(it.ItemUUID)) item.ItemUUID = it.ItemUUID; // optional
      return item;
    });

    const payload = {
      GiUUID      : headerPayload.GiUUID,               // client-provided key (CSV)
      ...(validPo ? { PoUUID: validPo } : {}),
      ...(postingDateLiteral ? { posting_date: postingDateLiteral } : {}),
      warehouse   : headerPayload.warehouse,
      status      : headerPayload.status || "NEW",
      [NAV_PROP]  : { results: itemResults }
    };

    return new Promise((resolve, reject) => {
      oModel.create("/GoodsIssues", payload, {
        success: resolve,
        error  : (e) => reject(new Error(e?.message || e?.responseText || "Deep create failed"))
      });
    });
  }

  /* =========================
   * Controller
   * ========================= */

  return Controller.extend("project1.controller.GoodsIssue", {

    onInit: function () {
      // Model for import previews
      this.getView().setModel(new JSONModel({
        headerRows: [],
        itemRows  : []
      }), "import");

      // Items filter state
      this._selectedGiUUID = "__NONE__";

      // SmartTable items: always filter by selected GiUUID
      const stItems = this.byId("stGIItems");
      if (stItems) {
        stItems.attachBeforeRebindTable(this.onBeforeRebindItems, this);
       
      }
    },

    // Header selection -> filter Items
  onHeadItemPress: function (oEvent) {
  const oCtx = oEvent.getSource().getBindingContext();
  if (!oCtx) return;
  this._selectedGiUUID = oCtx.getProperty("GiUUID") || null;
  this.byId("stGIItems")?.rebindTable();
},

onHeadSelectionChange: function (oEvent) {
  const oItem = oEvent.getParameter("listItem");
  this._selectedGiUUID = oItem?.getBindingContext()?.getProperty("GiUUID") || null;
  this.byId("stGIItems")?.rebindTable();
},
   onBeforeRebindItems: function (oEvent) {
  const params = oEvent.getParameter("bindingParams");

  // If nothing is selected yet (or the value isn't a valid GUID), cancel this binding
  if (!this._selectedGiUUID || !/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(this._selectedGiUUID)) {
    params.preventTableBind = true;               // ← stops SmartTable from sending a GET
    return;
  }

  // Otherwise, apply the GiUUID filter for the selected header
  params.filters = params.filters || [];
  params.filters.push(new sap.ui.model.Filter("GiUUID", sap.ui.model.FilterOperator.EQ, this._selectedGiUUID));
},

    /* ===== Import Dialog ===== */
    _ensureImportDialog: async function () {
      if (!this._pDlg) {
        this._pDlg = Fragment.load({
          id: this.getView().getId(),
          name: "project1.view.ImportGoodsIssue",
          controller: this
        }).then(d => (this.getView().addDependent(d), d));
      }
      return this._pDlg;
    },
    onOpenImport: async function () {
      const dlg = await this._ensureImportDialog();
      this.getView().getModel("import").setData({ headerRows: [], itemRows: [] }, true);
      dlg.open();
    },
    onCancelImport: async function () {
      const dlg = await this._ensureImportDialog();
      dlg.close();
    },
    onClearHeader: function () {
      this.getView().getModel("import").setProperty("/headerRows", []);
      MessageToast.show("Cleared header preview");
    },
    onClearItems: function () {
      this.getView().getModel("import").setProperty("/itemRows", []);
      MessageToast.show("Cleared items preview");
    },
    onClearAll: function () {
      const m = this.getView().getModel("import");
      m.setProperty("/headerRows", []);
      m.setProperty("/itemRows", []);
      MessageToast.show("Cleared previews");
    },

    /* ===== File Upload (CSV) ===== */
    onHeaderFileChange: async function (oEvent) {
      try {
        const file = oEvent.getParameter("files")?.[0];
        if (!file) { MessageBox.warning("No header file selected."); return; }
        if (!/\.csv$/i.test(file.name)) { MessageBox.warning("Please select a .csv file for Header."); return; }

        const rows = await readCsv(file);
        const mapped = mapHeaderRows(rows);
        if (!mapped.length) { MessageBox.warning("Header CSV has no valid rows."); return; }
        this.getView().getModel("import").setProperty("/headerRows", mapped);
        MessageToast.show(`Header parsed: ${mapped.length} row(s).`);
      } catch (e) {
        MessageBox.error(e?.message || "Header CSV parse failed");
      }
    },
    onItemsFileChange: async function (oEvent) {
      try {
        const file = oEvent.getParameter("files")?.[0];
        if (!file) { MessageBox.warning("No items file selected."); return; }
        if (!/\.csv$/i.test(file.name)) { MessageBox.warning("Please select a .csv file for Items."); return; }

        const rows = await readCsv(file);
        const mapped = mapItemRows(rows);
        if (!mapped.length) { MessageBox.warning("Items CSV has no valid rows."); return; }
        this.getView().getModel("import").setProperty("/itemRows", mapped);
        MessageToast.show(`Items parsed: ${mapped.length} row(s).`);
      } catch (e) {
        MessageBox.error(e?.message || "Items CSV parse failed");
      }
    },

    /* ===== Final Upload (Deep Create) ===== */
    onFinalUpload: async function () {
      const oModel  = this.getView().getModel(); // OData V2
      const headers = this.getView().getModel("import").getProperty("/headerRows") || [];
      const items   = this.getView().getModel("import").getProperty("/itemRows")   || [];

      if (!headers.length) { MessageBox.error("No header rows found."); return; }
      if (!items.length)   { MessageBox.error("No item rows found.");   return; }

      // Group items by GiUUID
      const hdrMap = new Map(headers.map(h => [h.GiUUID, h]));
      const itmMap = new Map();
      items.forEach(it => {
        if (!itmMap.has(it.GiUUID)) itmMap.set(it.GiUUID, []);
        itmMap.get(it.GiUUID).push(it);
      });

      for (const gi of hdrMap.keys()) {
        if (!itmMap.has(gi) || !itmMap.get(gi)?.length) {
          MessageBox.error("No items found for GiUUID='" + gi + "'");
          return;
        }
      }

      BusyIndicator.show(0);
      let ok = 0, fail = 0, errors = [];

      try {
        for (const [gi, h] of hdrMap.entries()) {
          const its = (itmMap.get(gi) || []).map(x => ({ ...x }));
          try {
            await createGoodsIssueDeep(oModel, h, its);
            ok++;
          } catch (e) {
            fail++;
            errors.push(`GiUUID ${gi}: ${e.message}`);
          }
        }
      } finally {
        BusyIndicator.hide();
      }

      if (fail === 0) {
        MessageToast.show(`Import complete. Created: ${ok}, Failed: ${fail}`);
      } else {
        MessageBox.warning(`Import finished with errors.\nCreated: ${ok}, Failed: ${fail}\n\n${errors.join("\n")}`);
      }

      // Close dialog + refresh
      const dlg = await this._ensureImportDialog();
      dlg.close();

      const oHeadST = this.byId("stGIHead");
      if (oHeadST && oHeadST.rebindTable) oHeadST.rebindTable();

      this._selectedGiUUID = "__NONE__";
      const stItems = this.byId("stGIItems");
      if (stItems) stItems.rebindTable();
    }

  });
});