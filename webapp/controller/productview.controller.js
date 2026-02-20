
sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel",
  
"sap/ui/table/RowAction",
  "sap/ui/table/RowActionItem"

], function (Controller, MessageToast, MessageBox, Fragment, JSONModel, RowAction, RowActionItem) {
  "use strict";

  // -------------------- Helper functions (module-scope) --------------------


function _findCartIndexByProductId(aItems, productId) {
  if (!productId) { return -1; }
  for (var i = 0; i < aItems.length; i++) {
    if (String(aItems[i].product_id) === String(productId)) {
      return i;
    }
  }
  return -1;
}

function errToText(e) {
  try {
    if (typeof e === "string") { return e; }
    if (e && typeof e.message === "string") { return e.message; }
    if (e && e.responseText) { return String(e.responseText); }
    if (e && e.response && (e.response.body || e.response.statusText)) {
      return String(e.response.body || e.response.statusText);
    }
    // RAP deep error details, if present:
    var det = e && e.response && e.response.data &&
              e.response.data.error &&
              e.response.data.error.innererror &&
              e.response.data.error.innererror.errordetails;
    if (Array.isArray(det) && det.length) {
      return det.map(function (x) { return x.message; }).join("\n");
    }
  } catch (ignore) { /* fall through */ }
  try { return JSON.stringify(e); } catch (ignore2) { return String(e); }
}

  
// Coerce any input to a whole number string (no decimals).
// Returns "" if not a finite number.
function toIntegerString(raw) {
  var s = String(raw == null ? "" : raw)
    .trim()
    .replace(/[^0-9.,-]/g, "")  // keep digits, dot, comma, minus
    .replace(",", ".");         // convert decimal comma to dot

  var n = Number(s);
  if (!isFinite(n)) return "";

  // Choose rounding rule that fits your business:
  // - Math.round(n)   -> nearest integer
  // - Math.floor(n)   -> round down
  // - Math.ceil(n)    -> round up
  return String(Math.round(n));
}


  function toFixed2(raw) {
    if (raw == null || raw === "") return "0.00";
    var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
    if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) {
      s = s.replace(/,/g, "");
    } else if (s.indexOf(",") !== -1) {
      s = s.replace(",", ".");
    }
    var n = Number(s);
    if (!isFinite(n)) n = 0;
    return n.toFixed(2);
  }

  function normalizeImageUrl(raw) {
    if (!raw) return "";
    let s = String(raw).trim();

    // strip wrapping quotes if any
    s = s.replace(/^"+|"+$/g, "");

    // If relative path, prefix with your base
    const isAbsolute = /^https?:\/\//i.test(s);
    if (!isAbsolute && s.startsWith("/")) {
      s = "https://mycdn.example.com" + s; // <-- change to your base host
    }

    // Force https for http links (optional)
    s = s.replace(/^http:\/\//i, "https://");

    return s;
  }

  function splitCsvRow(row) {
    const result = [];
    let cur = "";
    let inQuotes = false;

    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '"') {
        // Toggle quotes or handle escaped quotes
        if (inQuotes && row[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        result.push(cur);
        cur = "";
      } else {
        cur += ch;
      }
    }
    result.push(cur);
    return result;
  }

  function normalizePrice(raw) {
    if (raw == null) return "";
    let s = String(raw).trim();

    // Remove everything except digits, dot, comma, minus
    s = s.replace(/[^0-9.,-]/g, "");

    // If both '.' and ',' appear, treat ',' as thousands separator → remove ','
    if (s.includes(".") && s.includes(",")) {
      s = s.replace(/,/g, "");
    } else {
      // If only ',' exists, treat it as decimal separator
      if (s.includes(",") && !s.includes(".")) {
        s = s.replace(",", ".");
      }
    }

    // Collapse multiple dots and trim
    s = s.replace(/\.{2,}/g, ".").trim();

    // Final validation
    if (!/^[-+]?\d*(\.\d+)?$/.test(s)) {
      return "";
    }
    return s;
  }

  function enforceScale(s, scale) {
    if (!s) return "";
    const n = Number(s);
    if (!isFinite(n)) return "";
    return n.toFixed(scale);
  }

  function extractCurrency(raw, fallback) {
    if (!raw) return fallback || "";
    const m = String(raw).toUpperCase().match(/\b[A-Z]{3}\b/);
    return m ? m[0] : (fallback || "");
  }

  // ------------------------------------------------------------------------

  return Controller.extend("project1.controller.productview", {

    
onInit: function () {

  


  this._csvFile = null;

  // UI model for button enablement
  var oUiModel = new sap.ui.model.json.JSONModel({
    orderEnabled: false,
    deleteEnabled: false
  });
  this.getView().setModel(oUiModel, "ui");

  var oST = this.byId("ProductsTable");
  if (oST) {
    oST.attachInitialise(this._onSmartTableInitialised, this);
  } else {
    // Safety: if not yet created, ensure attach after view renders
    this.getView().addEventDelegate({
      onAfterShow: function () {
        var oST2 = this.byId("ProductsTable");
        if (oST2 && !oST2._initAttached) {
          oST2.attachInitialise(this._onSmartTableInitialised, this);
          oST2._initAttached = true;
        }
      }.bind(this)
    });

    // in onInit (productview.controller.js)

if (!this.getOwnerComponent().getModel("cart")) {
  this.getOwnerComponent().setModel(new sap.ui.model.json.JSONModel({ items: [] }), "cart");
}

  }

  // ---- Safe wrappers to always pass strings to MessageBox/MessageToast ----
  (function () {
    try {
      // Wrap MessageBox.error once
      if (sap.m && sap.m.MessageBox && !sap.m.MessageBox._wrappedForString) {
        var _origMBErr = sap.m.MessageBox.error;
        sap.m.MessageBox.error = function (vText, mOptions) {
          try {
            if (typeof vText !== "string") {
              if (vText && typeof vText.message === "string") {
                vText = vText.message;
              } else if (vText && vText.responseText) {
                vText = String(vText.responseText);
              } else if (vText && vText.response && (vText.response.body || vText.response.statusText)) {
                vText = String(vText.response.body || vText.response.statusText);
              } else {
                try { vText = JSON.stringify(vText); }
                catch (e) { vText = String(vText); }
              }
            }
          } catch (ignore) {
            vText = "Unexpected error";
          }
          return _origMBErr.call(sap.m.MessageBox, vText, mOptions);
        };
        sap.m.MessageBox._wrappedForString = true;
      }

      // Wrap MessageToast.show once
      if (sap.m && sap.m.MessageToast && !sap.m.MessageToast._wrappedForString) {
        var _origMTShow = sap.m.MessageToast.show;
        sap.m.MessageToast.show = function (vText, mOptions) {
          try {
            if (typeof vText !== "string") {
              vText = String(vText && vText.message ? vText.message : vText);
            }
          } catch (ignore) {
            vText = "Unexpected error";
          }
          return _origMTShow.call(sap.m.MessageToast, vText, mOptions);
        };
        sap.m.MessageToast._wrappedForString = true;
      }
    } catch (ignore) {
      // No-op: if wrapping fails, original functions still work
    }
  })(); // <-- IMPORTANT: actually invoke the IIFE
},

    // === Side Navigation ===
    onToggleSideNav: function () {
      var oToolPage = this.byId("toolPage");
      oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
    },

    onSideItemSelect: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      switch (sKey) {
        case "home":
          oRouter.navTo("home");
          break;
        case "orders":
          oRouter.navTo("orders");
          break;
        case "feedback":
          oRouter.navTo("feedback");
          break;
        default:
          MessageToast.show("Unknown navigation: " + sKey);
      }
    },

    // === Table refresh ===
    onRefresh: function () {
      var oST = this.byId("ProductsTable");
      if (oST && oST.rebindTable) {
        oST.rebindTable(true);
      }
    },

    // === File selection ===
    onFileChange: function (oEvent) {
      var aFiles = oEvent.getParameter("files");
      if (aFiles && aFiles.length) {
        this._csvFile = aFiles[0];
        MessageToast.show("File selected: " + this._csvFile.name);
      } else {
        this._csvFile = null;
        MessageToast.show("No file selected.");
      }
    },

    // === Upload CSV -> Batch Create to /ProductCatalog ===
    onUpload: function () {
      if (!this._csvFile) {
        MessageToast.show("Choose a CSV file first.");
        return;
      }

      var reader = new FileReader();
      reader.onload = function (e) {
        var csvText = e.target.result;
        this._importCsvToBackend(csvText);
      }.bind(this);
      reader.onerror = function () {
        MessageBox.error("Failed to read the file.");
      };

      reader.readAsText(this._csvFile, "UTF-8");
    },

    // Parse CSV and create entities to /ProductCatalog (OData V2)
    _importCsvToBackend: async function (csvText) {
      try {
        var oModel = this.getView().getModel(); // OData V2 default model

        // --- CSV rows (normalize newlines, drop empty lines) ---
        var rows = String(csvText).replace(/\r\n/g, "\n").split("\n").filter(function (r) {
          return r.trim().length > 0;
        });
        if (rows.length < 2) {
          MessageBox.error("CSV must have a header row and at least one data row.");
          return;
        }

        // Header with quotes support
        var headers = splitCsvRow(rows[0]).map(function (h) { return h.trim(); });
        var idxOf = function (name) {
          var l = String(name).toLowerCase();
          for (var i = 0; i < headers.length; i++) {
            if (headers[i].toLowerCase() === l) return i;
          }
          return -1;
        };

        // Indices for expected headers (case-insensitive)
        var iProductId = idxOf("ProductId"); // optional if numbering: managed
        var iName      = idxOf("Name");
        var iBrand     = idxOf("Brand");
        var iCategory  = idxOf("Category");
        var iPrice     = idxOf("Price");
        var iCurrency  = idxOf("Currency");
        var iUom       = idxOf("Uom");
        var iDesc      = idxOf("Description");
        var iSpecs     = idxOf("Specs");
        var iImageUrl  = idxOf("ImageUrl");

        if (iPrice === -1) {
          MessageBox.error("CSV is missing the required 'Price' column.");
          return;
        }

        // --- Batch create setup ---
        oModel.setUseBatch(true);
        var sGroupId = "uploadCSV";
        oModel.setDeferredGroups([sGroupId]);

        var createdCount = 0;
        var skipped = [];

        // Helper to read a column value by index
        var getVal = function (arr, idx) {
          return (idx >= 0 && idx < arr.length) ? (arr[idx] || "").trim() : "";
        };

        // Adjust to your service's scale; typical is 2 for currency amounts
        var PRICE_SCALE = 2;

        // Build create requests
        for (var r = 1; r < rows.length; r++) {
          var cols = splitCsvRow(rows[r]);
          if (!cols || !cols.length) continue;

          var rawPriceCell = getVal(cols, iPrice);
          var rawCurrency  = getVal(cols, iCurrency);

          var rawImage = getVal(cols, iImageUrl);
          var imageUrl = normalizeImageUrl(rawImage); // currently not used; attach if needed

          // Currency: take dedicated column, else parse from price text, default INR
          var currency = rawCurrency || extractCurrency(rawPriceCell, "INR");

          // Normalize and scale price to pure decimal string
          var priceStr = normalizePrice(rawPriceCell);
          priceStr = enforceScale(priceStr, PRICE_SCALE);

          // If price failed to normalize, skip row (avoid sending invalid values)
          if (!priceStr) {
            skipped.push({ row: r + 1, reason: "Invalid price: " + rawPriceCell });
            continue;
          }

          // If you want RAP numbering to generate the ID, omit ProductId when empty
          var productId = getVal(cols, iProductId) || undefined;

          var payload = {
            // ProductId: productId, // uncomment only if your entity allows client-specified IDs
            Name        : getVal(cols, iName),
            Brand       : getVal(cols, iBrand),
            Category    : getVal(cols, iCategory),
            Price       : priceStr,                // pure decimal string for Edm.Decimal
            Currency    : currency || "INR",       // ISO 4217 currency expected by sap:unit
            Uom         : getVal(cols, iUom) || "EA",
            Description : getVal(cols, iDesc),
            Specs       : getVal(cols, iSpecs),
            ImageUrl    : getVal(cols, iImageUrl)  // or use "imageUrl" (normalized) if desired
          };

          oModel.create("/ProductCatalog", payload, {
            batchGroupId: sGroupId,
            success: function () { createdCount++; }
          });
        }

        // Submit batch
        await new Promise(function (resolve, reject) {
          oModel.submitChanges({
            batchGroupId: sGroupId,
            success: resolve,
            error: reject
          });
        });

        var msg = "CSV import done. Created " + createdCount + " records.";
        if (skipped.length) {
          msg += " Skipped " + skipped.length + " row(s). Open console for details.";
          // eslint-disable-next-line no-console
          console.warn("Skipped rows:", skipped);
        }
        MessageToast.show(msg);
        this.onRefresh();

      } catch (err) {
        MessageBox.error("Import failed. See console for details.");
        // eslint-disable-next-line no-console
        console.error(err);
      }
    },

    // If you add static filters/sort or select/expand, do it here
   // Keep/Replace with this: enforce row type on each rebind
onBeforeRebindProducts: function (oEvent) {
  var oST = oEvent.getSource();
  // Defer to end of turn so SmartTable has prepared inner table/binding
  setTimeout(function () {
    var oTable = oST.getTable();
    if (oTable && oTable.isA("sap.m.Table")) {
      var oBI = oTable.getBindingInfo("items");
      if (oBI && oBI.template && oBI.template.isA("sap.m.ColumnListItem")) {
        if (oBI.template.getType() !== sap.m.ListType.Navigation) {
          oBI.template.setType(sap.m.ListType.Navigation);
          oTable.bindItems(oBI);
        }
      }
    } else if (oTable && oTable.isA("sap.ui.table.Table")) {
      if (!oTable.getRowActionTemplate() && sap.ui.table && sap.ui.table.RowAction) {
        var oRowAction = new sap.ui.table.RowAction({
          items: [ new sap.ui.table.RowActionItem({ type: "Navigation", press: this.onGridRowNavigate.bind(this) }) ]
        });
        oTable.setRowActionTemplate(oRowAction);
        oTable.setRowActionCount(1);
      }
    }
  }.bind(this), 0);
},

    // === SmartTable initialised -> configure selection (checkboxes) ===
// === SmartTable initialised -> configure selection + chevron (navigation) ===
_onSmartTableInitialised: function (oEvent) {
  var oST = oEvent.getSource();
  var oTable = oST.getTable();
  if (!oTable) { return; }

  var oUi = this.getView().getModel("ui");

  // --- ResponsiveTable (sap.m.Table) ---
  if (oTable.isA("sap.m.Table")) {
    // 1) Checkboxes (multi-select)
    oTable.setMode(sap.m.ListMode.MultiSelect);

    // 2) Chevron: set row template type = Navigation and rebind items
    var oBI = oTable.getBindingInfo("items");
    if (oBI && oBI.template && oBI.template.isA("sap.m.ColumnListItem")) {
      oBI.template.setType(sap.m.ListType.Navigation);
      // IMPORTANT: re-apply binding so template change is used for bound rows
      oTable.bindItems(oBI);
    }

    // 3) Navigate on row press
    oTable.detachItemPress(this.onProductItemPress, this);
    oTable.attachItemPress(this.onProductItemPress, this);

    // 4) Update button enablement on selection
    var fnUpdateSelectionState = function () {
      var iSel = oTable.getSelectedItems().length;
      oUi.setProperty("/orderEnabled",  iSel > 0);
      oUi.setProperty("/deleteEnabled", iSel > 0);
    }.bind(this);

    oTable.detachSelectionChange(fnUpdateSelectionState);
    oTable.attachSelectionChange(fnUpdateSelectionState);
    fnUpdateSelectionState();
    return;
  }

  // --- GridTable (sap.ui.table.Table) ---
  if (oTable.isA("sap.ui.table.Table")) {
    // Multi selection
    oTable.setSelectionMode(sap.ui.table.SelectionMode.MultiToggle);

    // Add RowAction chevron (requires sap/ui/table/RowAction & RowActionItem)
    if (sap.ui.table && sap.ui.table.RowAction && !oTable.getRowActionTemplate()) {
      var oRowAction = new sap.ui.table.RowAction({
        items: [
          new sap.ui.table.RowActionItem({ type: "Navigation", press: this.onGridRowNavigate.bind(this) })
        ]
      });
      oTable.setRowActionTemplate(oRowAction);
      oTable.setRowActionCount(1);
    }

    var fnUpdateGridSelection = function () {
      var iSel = oTable.getSelectedIndices().length;
      oUi.setProperty("/orderEnabled",  iSel > 0);
      oUi.setProperty("/deleteEnabled", iSel > 0);
    }.bind(this);

    oTable.detachRowSelectionChange(fnUpdateGridSelection, this);
    oTable.attachRowSelectionChange(fnUpdateGridSelection, this);
    fnUpdateGridSelection();
    return;
  }
},


    // === Order button -> open dialog for selected row ===
    onOrder: function () {
      var oST = this.byId("ProductsTable");
      if (!oST) { MessageToast.show("Table not ready."); return; }

      var oTable = oST.getTable();
      if (!oTable) { MessageToast.show("Inner table not ready."); return; }

      // sap.m.Table
      if (oTable.isA("sap.m.Table")) {
        var aSel = oTable.getSelectedItems();
        if (!aSel.length) {
          MessageToast.show("Select a product first.");
          return;
        }
        var oCtx = aSel[0].getBindingContext();
        if (!oCtx) { MessageToast.show("No context available."); return; }
        this._openOrderDialog(oCtx);
        return;
      }

      // sap.ui.table.Table
      if (oTable.isA("sap.ui.table.Table")) {
        var aIdx = oTable.getSelectedIndices();
        if (!aIdx.length) {
          MessageToast.show("Select a product first.");
          return;
        }
        var oCtx = oTable.getContextByIndex(aIdx[0]);
        if (!oCtx) { MessageToast.show("No context available."); return; }
        this._openOrderDialog(oCtx);
        return;
      }

      MessageToast.show("Unsupported table type.");
    },

    _parseYMD: function (sYmd) {
      if (!sYmd) { return null; }
      return sap.ui.core.format.DateFormat.getDateInstance({ pattern: "yyyy-MM-dd" }).parse(sYmd);
    },

    // Helper: today as Edm.Date (YYYY-MM-DD in UTC)
    _getTodayForEdmDate: function () {               // <-- ADDED
      var d = new Date();
      var yyyy = d.getUTCFullYear();
      var mm   = String(d.getUTCMonth() + 1).padStart(2, "0");
      var dd   = String(d.getUTCDate()).padStart(2, "0");
      return yyyy + "-" + mm + "-" + dd;
    },

    // Helper: now as DateTimeOffset (if your backend expects it) — not used by default
    _getNowForEdmDateTimeOffset: function () {       // <-- ADDED (optional)
      return new Date();
    },

    _openOrderDialog: async function (oProductCtx) {
      var oProd = oProductCtx.getObject() || {};
      // inside _openOrderDialog (keep everything else as-is)
var oDlgData = {
  // Header inputs (as you already have)
  currency    : oProd.Currency || "INR",

  // Item – add these three
  product_id  : oProd.ProductId || oProd.ProductID || oProd.Id || "",
  product_name: oProd.Name || "",         // already present
  category    : oProd.Category || "",     // NEW
  brand       : oProd.Brand || "",        // NEW

  uom         : oProd.Uom || "EA",
  unit_price  : toFixed2(oProd.Price || "0.00"),
  qty         : 1,
  amount      : toFixed2(oProd.Price || "0.00")
};

      // Load fragment once
      if (!this._oPOFragment) {
        this._oPOFragment = await Fragment.load({
          id: this.getView().getId(),
          name: "project1.view.CreatePO", // path must match your file
          controller: this
        });
        this.getView().addDependent(this._oPOFragment);
      }

      // Set/refresh dialog model
      this._oDlgModel = new JSONModel(oDlgData);
      this._oPOFragment.setModel(this._oDlgModel, "dlg");
      this._oPOFragment.open();
    },

   
onDlgQtyChange: function (oEvent) {
  var sVal = oEvent.getParameter("value");
  var intStr = toIntegerString(sVal);    // requires helper present
  var intNum = Number(intStr || 0);
  this._oDlgModel.setProperty("/qty", intNum);

  var unit = Number(this._oDlgModel.getProperty("/unit_price")) || 0;
  var amt = (intNum * unit).toFixed(2);
  this._oDlgModel.setProperty("/amount", amt);
},


    onDlgCancel: function () {
      if (this._oPOFragment) {
        this._oPOFragment.close();
      }
    },

   
onDlgCreate: async function () {
  var oView  = this.getView();
  var oModel = oView.getModel();
  var d      = this._oDlgModel.getData();

 
  if (!d.product_id){ sap.m.MessageBox.error("Product missing."); return; }

  // Coercions
  var qtyIntStr     = toIntegerString(d.qty);
  if (!qtyIntStr || Number(qtyIntStr) <= 0) {
    sap.m.MessageBox.error("Quantity is invalid. Enter a whole number > 0.");
    return;
  }
  var unitPriceStr  = toFixed2(d.unit_price);
  var ccy           = String(d.currency || "INR").trim().substring(0, 3).toUpperCase();
  var uom           = String(d.uom || "EA").trim().substring(0, 3).toUpperCase();
  var poDateValue   = new Date();

  var oHdrPayload = {
    
    po_date  : poDateValue,
    currency : ccy,
    status   : "ordered"
  };

  oView.setBusy(true);
  try {
    // 1) Create header, get its key
    const sPOKey = await new Promise(function (resolve, reject) {
      oModel.create("/PurchaseOrders", oHdrPayload, {
        success: function (oCreated) {
          // Try multiple ways to discover key
          // a) explicit property
          let key = oCreated && (oCreated.po_id || oCreated.PoId || oCreated.PO_ID);
          // b) parse from canonical __metadata.id
          if (!key && oCreated && oCreated.__metadata && oCreated.__metadata.id) {
            // matches .../PurchaseOrders(guid'xxxxxxxx-...') or .../PurchaseOrders(PoId=guid'...')
            const m1 = /PurchaseOrders\(guid'([0-9a-fA-F-]+)'\)/.exec(oCreated.__metadata.id);
            const m2 = /PurchaseOrders\(\s*PoId\s*=\s*guid'([0-9a-fA-F-]+)'\s*\)/i.exec(oCreated.__metadata.id);
            if (m1 && m1[1]) key = m1[1];
            else if (m2 && m2[1]) key = m2[1];
          }
          if (!key) {
            reject(new Error("Could not obtain PurchaseOrder key (po_id)."));
          } else {
            resolve(key);
          }
        },
        error: reject
      });
    });

    // 2) Post item to the navigation collection (use your nav name: to_items)
    const sItemsPath = "/PurchaseOrders(guid'" + String(sPOKey) + "')/toto_Items";

    // build item payload (ADD the three fields below)
const oItemPayload = {
  product_id : d.product_id,
  prod_name  : d.product_name,  // NEW
  category   : d.category,      // NEW
  brand      : d.brand,         // NEW
  qty        : qtyIntStr,
  uom        : uom,
  unit_price : unitPriceStr,
  currency   : ccy,
  status     : "ordered"
};

    await new Promise(function (resolve, reject) {
      oModel.create(sItemsPath, oItemPayload, {
        success: resolve,
        error  : function (e) {
          sap.m.MessageBox.error(errToText(e));
          reject(e);
        }
      });
    });

    oModel.refresh(true);

    sap.m.MessageToast.show("Purchase Order created.");
    if (this._oPOFragment) this._oPOFragment.close();
    this.onRefresh();

  } catch (e) {
    sap.m.MessageBox.error(errToText(e));
  } finally {
    oView.setBusy(false);
  }
},


    // (Optional) Keep grid-table helpers if you still navigate elsewhere
    _onGridCellClick: function (oEvent) {
      // Intentionally not used now to avoid opening dialogs on click
      var oCtx = oEvent.getParameter("rowBindingContext");
      this._navToProductDetailByContext(oCtx);
    },

    _navToProductDetailByContext: function (oCtx) {
      if (!oCtx) {
        MessageToast.show("No context available.");
        return;
      }
      var oRow = oCtx.getObject();
      if (!oRow || !oRow.ProductId) {
        MessageToast.show("No ProductId found on the row.");
        return;
      }

      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      oRouter.navTo("ProductDetail", { ProductId: encodeURIComponent(oRow.ProductId) });
    },

    myorders: function () {
      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      oRouter.navTo("Orders");
    },

    

onAddToCart: async function () {
  try {
    const oST = this.byId("ProductsTable");
    if (!oST) { sap.m.MessageToast.show("Table not ready."); return; }

    const oTable = oST.getTable();
    let aCtx = [];
    if (oTable.isA("sap.m.Table")) {
      aCtx = oTable.getSelectedItems().map(it => it.getBindingContext());
    } else if (oTable.isA("sap.ui.table.Table")) {
      aCtx = oTable.getSelectedIndices().map(idx => oTable.getContextByIndex(idx));
    }
    aCtx = aCtx.filter(Boolean);

    if (!aCtx.length) {
      sap.m.MessageToast.show("Select a product first.");
      return;
    }

    const oModel = this.getView().getModel();
    const prop   = await this._getCartPropMap();  // 👈 resolve names from metadata

    // Use batch so we can await results and count successes
    const GROUP = "cartAdd";
    oModel.setUseBatch(true);
    oModel.setDeferredGroups([GROUP]);

    let requested = 0;
    let okCount   = 0;

    aCtx.forEach(ctx => {
      const row = ctx.getObject() || {};

      const productId = row.ProductId || row.ProductID || row.Id || row.product_id || "";
      if (!productId) {
        // Skip silently if row doesn’t have an ID
        return;
      }

      // Build payload using mapped property names
      const payload = {};
      payload[prop.ProductId] = productId;
      payload[prop.ProdName]  = row.Name || row.name || "";
      payload[prop.Category]  = row.Category || row.category || "";
      payload[prop.Brand]     = row.Brand || row.brand || "";
      payload[prop.Uom]       = (row.Uom || row.uom || "EA").substring(0,3).toUpperCase();
      payload[prop.UnitPrice] = this._toFixed2(row.Price || row.unit_price || 0); // Edm.Decimal → string
      payload[prop.Qty]       = "1";
      payload[prop.Amount]    = this._toFixed2(row.Price || row.unit_price || 0);
      payload[prop.Currency]  = (row.Currency || row.currency || "INR").substring(0,3).toUpperCase();

      requested++;

      oModel.create("/CartItems", payload, {
        batchGroupId: GROUP,
        success: () => { okCount++; },
        error:   (e) => {
          // eslint-disable-next-line no-console
          console.error("[CartItems create] failed", e && (e.responseText || e));
        }
      });
    });

    if (!requested) {
      sap.m.MessageToast.show("No valid rows to add (missing ProductId).");
      return;
    }

    // Submit and await batch so we count final okCount
    await new Promise((resolve, reject) => {
      oModel.submitChanges({
        batchGroupId: GROUP,
        success: resolve,
        error:   reject
      });
    });

    // Optional: refresh Cart SmartTable if it’s on-screen in another route
    oModel.refresh(true);

    sap.m.MessageToast.show(okCount + " item(s) added to cart.");
  } catch (e) {
    sap.m.MessageBox.error(this._errToText ? this._errToText(e) : String(e));
  }
},

// reuse your format/error helpers or add
_toFixed2: function (raw) {
  if (raw == null || raw === "") return "0.00";
  var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
  if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) s = s.replace(/,/g, "");
  else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
  var n = Number(s);
  if (!isFinite(n)) n = 0;
  return n.toFixed(2);
},
_errToText: function (e) {
  try {
    if (typeof e === "string") return e;
    if (e && e.message) return e.message;
    if (e && e.responseText) return String(e.responseText);
    if (e && e.response && (e.response.body || e.response.statusText)) {
      return String(e.response.body || e.response.statusText);
    }
    var det = e && e.response && e.response.data && e.response.data.error &&
              e.response.data.error.innererror && e.response.data.error.innererror.errordetails;
    if (Array.isArray(det) && det.length) return det.map(x => x.message).join("\n");
  } catch(_) {}
  try { return JSON.stringify(e); } catch(_) { return String(e); }
},

// helpers (reuse yours)
_toFixed2: function (raw) {
  if (raw == null || raw === "") return "0.00";
  var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
  if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) s = s.replace(/,/g, "");
  else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
  var n = Number(s);
  if (!isFinite(n)) n = 0;
  return n.toFixed(2);
},
_errToText: function (e) {
  try {
    if (typeof e === "string") return e;
    if (e && e.message) return e.message;
    if (e && e.responseText) return String(e.responseText);
    if (e && e.response && (e.response.body || e.response.statusText)) {
      return String(e.response.body || e.response.statusText);
    }
    const det = e && e.response && e.response.data && e.response.data.error &&
                e.response.data.error.innererror && e.response.data.error.innererror.errordetails;
    if (Array.isArray(det) && det.length) return det.map(x => x.message).join("\n");
  } catch(_) {}
  try { return JSON.stringify(e); } catch(_) { return String(e); }
},


 opencart: function () {
      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      oRouter.navTo("cart");
    },

    // productview.controller.js
// Put this in productview.controller.js (or a common util controller)
_getCartPropMap: async function () {
  if (this._cartPropMap) return this._cartPropMap;

  const oModel = this.getView().getModel();           // default OData V2 model
  const oMeta  = oModel.getMetaModel();
  await oMeta.loaded();

  const container = oMeta.getODataEntityContainer();
  const es = (container.entitySet || []).find(s => s.name === "CartItems");
  if (!es) { throw new Error("EntitySet 'CartItems' not found in $metadata."); }

  const et = oMeta.getODataEntityType(es.entityType);
  const props = (et.property || []).map(p => p.name);

  function pick(pascal, snake) {
    if (props.includes(pascal)) return pascal;
    if (props.includes(snake))  return snake;
    return pascal; // default
  }

  this._cartPropMap = {
    CartItemId: pick("CartItemId", "cart_item_id"),
    ProductId : pick("ProductId",  "product_id"),
    ProdName  : pick("ProdName",   "prod_name"),
    Category  : pick("Category",   "category"),
    Brand     : pick("Brand",      "brand"),
    Uom       : pick("Uom",        "uom"),
    UnitPrice : pick("UnitPrice",  "unit_price"),
    Qty       : pick("Qty",        "qty"),
    Amount    : pick("Amount",     "amount"),
    Currency  : pick("Currency",   "currency")
  };
  return this._cartPropMap;
},


onProductItemPress: function (oEvent) {
  var oLI  = oEvent.getParameter("listItem");
  var oCtx = oLI && oLI.getBindingContext();
  if (!oCtx) { sap.m.MessageToast.show("No context"); return; }

  var sId = oCtx.getProperty("ProductId") || oCtx.getProperty("ProductID") || oCtx.getProperty("Id");
  if (!sId) { sap.m.MessageToast.show("Missing ProductId"); return; }

  var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
  oRouter.navTo("ProductDetails", {
    ProductId: sId, // do not encode manually
    layout   : "TwoColumnsMidExpanded"
  });
},

onGridRowNavigate: function (oEvent) {
  var oTable = oEvent.getSource().getParent(); // RowAction -> Table
  var iIndex = oEvent.getParameter("row").getIndex();
  var oCtx   = oTable.getContextByIndex(iIndex);
  if (!oCtx) { sap.m.MessageToast.show("No context"); return; }

  var sId = oCtx.getProperty("ProductId") || oCtx.getProperty("ProductID") || oCtx.getProperty("Id");
  var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
  oRouter.navTo("ProductDetails", {
    ProductId: encodeURIComponent(sId),
    layout   : "TwoColumnsMidExpanded"
  });
},
  });
});
