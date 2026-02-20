sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/ui/model/Sorter",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/m/MessageToast",
  "sap/m/MessageBox"
], function (Controller, JSONModel, Sorter, Filter, FilterOperator, MessageToast, MessageBox) {
  "use strict";

  return Controller.extend("project1.controller.ReturnRequests", {

    onInit: function () {
      // Small UI state model to track selected count
      this.getView().setModel(new JSONModel({ selectedCount: 0 }), "ui");
    },

    /* ================= SmartTable lifecycle ================= */

    onSmartTableInitialised: function (oEvent) {
      var oSmartTable = oEvent.getSource();
      var oInnerTable = oSmartTable.getTable();
      if (!oInnerTable || !oInnerTable.isA("sap.m.Table")) {
        // eslint-disable-next-line no-console
        console.warn("[Returns] Inner table is not sap.m.Table");
        return;
      }

      // Multi-select with checkboxes
      oInnerTable.setMode("MultiSelect");

      // Keep selection count in the toolbar
      oInnerTable.detachSelectionChange(this._onSelectionChange, this);
      oInnerTable.attachSelectionChange(this._onSelectionChange, this);

      // After data updates, re-sync selection count
      oInnerTable.detachUpdateFinished(this._syncSelectionCount, this);
      oInnerTable.attachUpdateFinished(this._syncSelectionCount, this);

      // Optionally mark rows "Inactive" (no navigation in this table)
      var fnMarkType = function () {
        (oInnerTable.getItems() || []).forEach(function (item) {
          if (item.setType) item.setType("Inactive");
        });
      };
      oInnerTable.attachUpdateFinished(fnMarkType);
      fnMarkType();
    },

    onBeforeRebindTable: function (oEvent) {
      // Tweak binding params: select only what you need; add default sort
      var mParams = oEvent.getParameter("bindingParams") || {};
      mParams.parameters = mParams.parameters || {};

      // IMPORTANT: use property names that exist in your service
      // If you use snake_case, change the list accordingly.
      mParams.parameters.select =
        "PoId,ItemId,ProductId,Qty,Uom,UnitPrice,Amount,Currency,Status,CreatedAt,CreatedBy";

      // Sort newest created first (adjust to your needs)
      mParams.sorter = [ new Sorter("CreatedAt", true) ];
    },

    /* ================= Selection helpers =================== */

    _onSelectionChange: function () {
      this._syncSelectionCount();
    },

    _syncSelectionCount: function () {
      var oSmartTable = this.byId("stReturns");
      if (!oSmartTable) return;

      var oInnerTable = oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      var iCount = aCtx ? aCtx.length : 0;

      this.getView().getModel("ui").setProperty("/selectedCount", iCount);
    },

    /* ================= Toolbar actions ===================== */

    onDeleteSelected: function () {
      var oSmartTable = this.byId("stReturns");
      if (!oSmartTable) return;

      var oInnerTable = oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      if (!aCtx || aCtx.length === 0) {
        return MessageToast.show("Select one or more return items to delete.");
      }

      var that = this;
      MessageBox.confirm("Delete selected return request(s)?", {
        icon: MessageBox.Icon.Warning,
        actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
        onClose: function (sAction) {
          if (sAction === MessageBox.Action.OK) that._deleteContexts(aCtx);
        }
      });
    },

    _deleteContexts: function (aContexts) {
      var oView  = this.getView();
      var oModel = oView.getModel();

      oView.setBusy(true);
      oModel.setUseBatch(true);
      var sGroupId = "returnsDelete";
      oModel.setDeferredGroups([sGroupId]);

      aContexts.forEach(function (oCtx) {
        var sPath = oCtx.getPath(); // e.g. "/ReturnItems(guid'...')"
        oModel.remove(sPath, { groupId: sGroupId, refreshAfterChange: false });
      });

      var that = this;
      oModel.submitChanges({
        groupId: sGroupId,
        success: function () {
          MessageToast.show("Deleted.");
          // Rebind SmartTable to reflect changes
          var oST = that.byId("stReturns");
          if (oST && oST.rebindTable) oST.rebindTable();
          // Clear selections and reset count
          var oInnerTable = oST && oST.getTable && oST.getTable();
          if (oInnerTable && oInnerTable.removeSelections) oInnerTable.removeSelections(true);
          that.getView().getModel("ui").setProperty("/selectedCount", 0);
          oView.setBusy(false);
        },
        error: function (e) {
          oView.setBusy(false);
          // eslint-disable-next-line no-console
          console.error("[Returns] Delete failed:", e);
          MessageBox.error("Failed to delete one or more rows.");
        }
      });
    },

    onRefresh: function () {
      var oST = this.byId("stReturns");
      if (oST && oST.rebindTable) oST.rebindTable();
    },

    /* ================= Formatters ========================== */

    fmtDec2: function (v) {
      var n = parseFloat(v);
      if (!isFinite(n)) n = 0;
      return n.toFixed(2);
    }

  });
});