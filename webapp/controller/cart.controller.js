sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Sorter",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/m/StepInput",
  "sap/ui/model/type/Float"
], function (Controller, JSONModel, Sorter, MessageToast, MessageBox, StepInput, FloatType) {
  "use strict";

  function toFixed2(raw) {
    if (raw == null || raw === "") return "0.00";
    var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
    if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) s = s.replace(/,/g, "");
    else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
    var n = Number(s);
    if (!isFinite(n)) n = 0;
    return n.toFixed(2);
  }
  function errToText(e) {
    try {
      if (typeof e === "string") return e;
      if (e && e.message) return e.message;
      if (e && e.responseText) return String(e.responseText);
      if (e && e.response && (e.response.body || e.response.statusText)) {
        return String(e.response.body || e.response.statusText);
      }
      var det = e && e.response && e.response.data && e.response.data.error &&
                e.response.data.error.innererror && e.response.data.error.innererror.errordetails;
      if (Array.isArray(det) && det.length) return det.map(function (x) { return x.message; }).join("\n");
    } catch (_) {}
    try { return JSON.stringify(e); } catch (_) { return String(e); }
  }

  return Controller.extend("project1.controller.cart", {

    onInit: function () {
      this.getView().setModel(new JSONModel({ selected: 0, count: 0 }), "ui");
      this._pn = null; // resolved property names (qty, unitPrice, amount)
    },

    onSmartTableInitialised: function (oEvent) {
      var oST = oEvent.getSource();
      var oTable = oST.getTable();
      if (!oTable || !oTable.isA("sap.m.Table")) return;

      // Selection mode & counters
      oTable.setMode("MultiSelect");

      var that = this;
      oTable.attachSelectionChange(function () {
        that.getView().getModel("ui").setProperty("/selected", oTable.getSelectedItems().length);
      });
      var quiet = function () {
        (oTable.getItems() || []).forEach(function (it) { it.setType && it.setType("Inactive"); });
      };
      oTable.attachUpdateFinished(function () {
        // keep counter up to date
        that.getView().getModel("ui").setProperty("/count", oTable.getItems().length);
        quiet();

        // Remove any "Copy" button (safety net)
        that._removeCopyButton(oST);

        // Resolve property names (qty/unitPrice/amount) once data exists
        that._resolvePropNames(oST); // sets this._pn

        // Apply Qty editors per row using the RESOLVED property names
        that._applyQtyEditors(oST);
      });

      // First pass
      quiet();
      this._removeCopyButton(oST);
    },

    onBeforeRebindTable: function (oEvent) {
      var p = oEvent.getParameter("bindingParams");
      p.parameters = p.parameters || {};
      // Keep your select; if backend uses lowercase, adjust it there.
      p.parameters.select = "CartItemId,ProductId,ProdName,Category,Brand,Qty,Uom,UnitPrice,Amount,Currency";
      p.sorter = [ new Sorter("ProdName", false) ];
    },

    onDeleteSelected: function () {
      var oST = this.byId("stCart");
      var oTable = oST.getTable();
      var aCtx = oTable.getSelectedContexts();
      if (!aCtx || !aCtx.length) return MessageToast.show("Select row(s) to remove.");

      var that = this;
      MessageBox.confirm("Remove selected item(s) from cart?", {
        icon: MessageBox.Icon.Warning,
        onClose: function (act) { if (act === MessageBox.Action.OK) that._batchDelete(aCtx); }
      });
    },

    onClearCart: function () {
      var oST = this.byId("stCart");
      var b = oST.getBinding("items");
      var aCtx = b && b.getAllCurrentContexts ?
        b.getAllCurrentContexts() :
        oST.getTable().getItems().map(function (li) { return li.getBindingContext(); });

      if (!aCtx || !aCtx.length) return MessageToast.show("Cart is already empty.");

      var that = this;
      MessageBox.confirm("Clear all items from cart?", {
        icon: MessageBox.Icon.Warning,
        onClose: function (act) { if (act === MessageBox.Action.OK) that._batchDelete(aCtx); }
      });
    },

    _batchDelete: function (aContexts) {
      var oView = this.getView();
      var oModel = oView.getModel();
      oView.setBusy(true);

      oModel.setUseBatch(true);
      var sGroup = "cartDelete";
      oModel.setDeferredGroups([sGroup]);

      aContexts.forEach(function (ctx) {
        oModel.remove(ctx.getPath(), { groupId: sGroup, refreshAfterChange: false });
      });

      var oST = this.byId("stCart");
      oModel.submitChanges({
        groupId: sGroup,
        success: function () { MessageToast.show("Removed."); oST.rebindTable(); oView.setBusy(false); },
        error:   function (e)  { MessageBox.error(errToText(e)); oView.setBusy(false); }
      });
    },

    onOrderSelected: function () {
      var oST = this.byId("stCart");
      var oTable = oST.getTable();
      var aCtx = oTable.getSelectedContexts();
      if (!aCtx || !aCtx.length) return MessageToast.show("Select cart item(s) to order.");

      var aItems = aCtx.map(function (ctx) { return ctx.getObject(); });
      var that = this;
      MessageBox.confirm("Create a Purchase Order for " + aItems.length + " selected item(s)?", {
        actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
        emphasizedAction: MessageBox.Action.OK,
        onClose: function (act) { if (act === MessageBox.Action.OK) that._createPOFromCart(aCtx, aItems); }
      });
    },

    _createPOFromCart: async function (aContexts, aItems) {
      var oView  = this.getView();
      var oModel = oView.getModel();
      oView.setBusy(true);

      try {
        var headerCcy = (aItems[0] && (aItems[0].currency || aItems[0].Currency)) || "INR";
        var oHdr = { po_date: new Date(), currency: headerCcy, status: "ordered" };

        var sPOKey = await new Promise(function (resolve, reject) {
          oModel.create("/PurchaseOrders", oHdr, {
            success: function (oCreated) {
              var key = oCreated && (oCreated.po_id || oCreated.PoId);
              if (!key && oCreated && oCreated.__metadata && oCreated.__metadata.id) {
                var m1 = /PurchaseOrders\(guid'([0-9a-fA-F-]+)'\)/.exec(oCreated.__metadata.id);
                var m2 = /PurchaseOrders\(\s*PoId\s*=\s*guid'([0-9a-fA-F-]+)'\s*\)/i.exec(oCreated.__metadata.id);
                if (m1 && m1[1]) key = m1[1]; else if (m2 && m2[1]) key = m2[1];
              }
              key ? resolve(key) : reject(new Error("No PurchaseOrder key (po_id)"));
            },
            error: reject
          });
        });

        var sItemsPath = "/PurchaseOrders(guid'" + String(sPOKey) + "')/toto_Items"; // check metadata
        oModel.setUseBatch(true);
        var sGroup = "cartOrder";
        oModel.setDeferredGroups([sGroup]);

        aItems.forEach(function (it) {
          var qty = Math.max(1, Number(it.qty || it.Qty || 1));
          var unitPrice = Number(it.unit_price || it.UnitPrice || 0);
          var payload = {
            product_id : it.product_id || it.ProductId,
            prod_name  : it.prod_name  || it.ProdName || "",
            category   : it.category   || it.Category || "",
            brand      : it.brand      || it.Brand    || "",
            qty        : String(qty),
            uom        : (it.uom || it.Uom || "EA").substring(0,3).toUpperCase(),
            unit_price : toFixed2(unitPrice),
            currency   : (it.currency || it.Currency || "INR").substring(0,3).toUpperCase(),
            status     : "ordered"
          };
          // Optional: payload.amount = toFixed2(qty * unitPrice);

          oModel.create(sItemsPath, payload, { batchGroupId: sGroup });
        });

        await new Promise(function (resolve, reject) {
          oModel.submitChanges({ batchGroupId: sGroup, success: resolve, error: reject });
        });

        await new Promise(function (resolve, reject) {
          oModel.setUseBatch(true);
          var sDel = "cartDeleteAfter";
          oModel.setDeferredGroups([sDel]);
          aContexts.forEach(function (ctx) {
            oModel.remove(ctx.getPath(), { groupId: sDel, refreshAfterChange: false });
          });
          oModel.submitChanges({ groupId: sDel, success: resolve, error: reject });
        });

        oModel.refresh(true);
        MessageToast.show("Order created for " + aItems.length + " item(s).");

      } catch (e) {
        MessageBox.error(errToText(e));
      } finally {
        oView.setBusy(false);
      }
    },

    // -------------------- Helpers --------------------

    _removeCopyButton: function (oSmartTable) {
      var oToolbar = oSmartTable.getToolbar && oSmartTable.getToolbar();
      if (!oToolbar) return;

      (oToolbar.getContent() || []).slice().forEach(function (oCtrl) {
        try {
          var id = (oCtrl.getId && oCtrl.getId()) || "";
          var text = (oCtrl.getText && oCtrl.getText()) || "";
          var tooltip = (oCtrl.getTooltip && oCtrl.getTooltip()) || "";
          var icon = (oCtrl.getIcon && oCtrl.getIcon()) || "";

          var looksLikeCopy =
            /copy/i.test(id) ||
            /copy/i.test(text) ||
            /copy/i.test(tooltip) ||
            icon === "sap-icon://copy";

          if (looksLikeCopy) {
            oToolbar.removeContent(oCtrl);
            oCtrl.destroy();
          }
        } catch (e) { /* ignore */ }
      });
    },

    _resolvePropNames: function (oSmartTable) {
      if (this._pn && this._pn.qty && this._pn.unitPrice && this._pn.amount) return this._pn;

      var oTable = oSmartTable.getTable();
      var aItems = oTable.getItems();
      var obj = null;
      if (aItems && aItems.length && aItems[0].getBindingContext()) {
        obj = aItems[0].getBindingContext().getObject();
      }

      function pick(o, arr, fallback) {
        for (var i = 0; i < arr.length; i++) {
          var k = arr[i];
          if (o && Object.prototype.hasOwnProperty.call(o, k)) return k;
        }
        return fallback || arr[0];
      }

      // Try to auto-detect; fall back to common names
      var qty        = pick(obj, ["Qty","qty","Quantity","quantity"], "Qty");
      var unitPrice  = pick(obj, ["UnitPrice","unitPrice","unit_price","unitprice","price"], "UnitPrice");
      var amount     = pick(obj, ["Amount","amount","Total","total","line_total"], "Amount");

      this._pn = { qty: qty, unitPrice: unitPrice, amount: amount };
      return this._pn;
    },

    _applyQtyEditors: function (oSmartTable) {
      var pn = this._resolvePropNames(oSmartTable);
      var oTable = oSmartTable.getTable();
      var aCols = oTable.getColumns();
      if (!aCols || !aCols.length) return;

      // Find Qty column index by metadata (p13n) or by header text
      var colIdx = this._findQtyColumnIndex(oTable);
      if (colIdx < 0) {
        colIdx = this._findColumnIndexByHeaderText(oTable, /^(qty|quantity)$/i);
      }
      if (colIdx < 0) return;

      (oTable.getItems() || []).forEach(function (oItem) {
        if (!oItem || !oItem.getCells) return;
        var aCells = oItem.getCells();
        var oldCell = aCells[colIdx];
        if (!oldCell) return;

        // If already a StepInput, skip
        if (oldCell.isA && oldCell.isA("sap.m.StepInput")) return;

        // Replace cell with StepInput (ONLY 'change' event to support your UI5 version)
        try { oldCell.destroy(); } catch (_) {}

        var sQtyPath = pn.qty; // detected property name
        var oStep = new StepInput({
          value: { path: sQtyPath, type: new FloatType({}, { minimum: 1 }) },
          min: 1,
          step: 1,
          width: "7.5rem",
          change: this.onQtyChanged.bind(this)  // no liveChange
        });

        // Rebuild cells with StepInput at the same index
        var aNewCells = aCells.slice(0);
        aNewCells[colIdx] = oStep;
        oItem.removeAllCells();
        aNewCells.forEach(function (c) { oItem.addCell(c); });
      }.bind(this));
    },

    _findQtyColumnIndex: function (oTable) {
      var aCols = oTable.getColumns();
      for (var i = 0; i < aCols.length; i++) {
        var col = aCols[i];
        var p13n = this._readP13nData(col);
        if (p13n) {
          var lp = (p13n.leadingProperty || p13n.leadingProperties || p13n.property || p13n.sortProperty || "").toString();
          var ck = (p13n.columnKey || "").toString();
          if (/^(qty|quantity)$/i.test(lp) || /^(qty|quantity)$/i.test(ck)) return i;

          if (Array.isArray(p13n.leadingProperties)) {
            var hit = p13n.leadingProperties.some(function (p) { return /^(qty|quantity)$/i.test(String(p)); });
            if (hit) return i;
          }
        }
      }
      return -1;
    },

    _findColumnIndexByHeaderText: function (oTable, regex) {
      var aCols = oTable.getColumns();
      for (var i = 0; i < aCols.length; i++) {
        try {
          var hdr = aCols[i].getHeader();
          var txt = hdr && hdr.getText && hdr.getText();
          if (txt && regex.test(txt)) return i;
        } catch (_) {}
      }
      return -1;
    },

    _readP13nData: function (oColumn) {
      var d = oColumn.data && oColumn.data("p13nData");
      if (d) return d;

      if (oColumn.getCustomData) {
        var aCD = oColumn.getCustomData() || [];
        for (var i = 0; i < aCD.length; i++) {
          try {
            var cd = aCD[i];
            if (cd.getKey && cd.getKey() === "p13nData") {
              var v = cd.getValue && cd.getValue();
              if (typeof v === "string") { return JSON.parse(v); }
              else if (typeof v === "object") { return v; }
            }
          } catch (_) {}
        }
      }
      return null;
    },

   onQtyChanged: function (oEvent) {
  var oStep = oEvent.getSource();

  // Normalize value; enforce min=1
  var v = Number(oStep.getValue());
  if (!isFinite(v) || v < 1) v = 1;
  oStep.setValue(v);

  var oCtx = oStep.getBindingContext();
  if (!oCtx) return;

  var sPath  = oCtx.getPath();           // e.g., "/CartItems(guid'...')"
  var oModel = oCtx.getModel();
  var obj    = oCtx.getObject();

  // Read using PascalCase the backend exposes
  // (your schema shows these exact keys)
  var unitPriceRaw = obj.UnitPrice;      // string e.g. "123.45"
  var qtyStr       = String(v);          // we must send strings, not numbers
  var unitPriceNum = Number((unitPriceRaw || "0").toString().replace(",", "."));
  if (!isFinite(unitPriceNum)) unitPriceNum = 0;

  var amountNum = +(v * unitPriceNum).toFixed(2);
  var amountStr = amountNum.toFixed(2);  // backend expects string

  // Update UI model (keep everything in sync)
  oModel.setProperty(sPath + "/Qty", qtyStr);
  oModel.setProperty(sPath + "/Amount", amountStr);

  // Persist to backend using EXACT property names (PascalCase) and STRINGS
  var payload = {
    Qty: qtyStr,
    Amount: amountStr
    // UnitPrice normally doesn't change here; no need to send it.
  };

  try {
    oModel.update(sPath, payload, {
      merge: true,
      success: function () { /* optional: sap.m.MessageToast.show("Updated"); */ },
      error: function (e) {
        var msg = (e && (e.message || e.responseText)) || "Update failed";
        sap.m.MessageBox.error(msg);
      }
    });
  } catch (e) {
    sap.m.MessageBox.error((e && e.message) || "Update failed");
  }
},


  });
});