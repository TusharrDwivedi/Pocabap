sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/ui/core/Fragment",
  "sap/ui/model/Filter",
  "sap/ui/model/FilterOperator",
  "sap/ui/model/Sorter"
], function (Controller, JSONModel, MessageToast, MessageBox, Fragment, Filter, FilterOperator, Sorter) {
  "use strict";

  function _toFixed2(raw) {
    if (raw == null || raw === "") return "0.00";
    var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
    if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) s = s.replace(/,/g, "");
    else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
    var n = Number(s);
    if (!isFinite(n)) n = 0;
    return n.toFixed(2);
  }

  return Controller.extend("project1.controller.Orders", {

    onInit: function () {
      if (!this.getOwnerComponent().getModel("returns")) {
        this.getOwnerComponent().setModel(new sap.ui.model.json.JSONModel({ items: [] }), "returns");
      }
      this.getView().setModel(new JSONModel({ selectedCount: 0 }), "ui");
      this.getView().setModel(new JSONModel({}), "edit");

      this._sSelectedPOId = null;
      this._oSelectedPOCtx = null;

      // console.log("[Orders] onInit done");
    },

    /* -------- SmartTable: init/sort/select -------- */

    onSmartTableInitialised: function (oEvent) {
      var oSmartTable = oEvent.getSource();
      var oInnerTable = oSmartTable.getTable();

      if (!oInnerTable || !oInnerTable.isA("sap.m.Table")) return;

      // ✅ Checkboxes
      oInnerTable.setMode("MultiSelect");

      // ✅ Chevron type
      var fnMarkNav = function () {
        (oInnerTable.getItems() || []).forEach(function (item) {
          if (item.setType) item.setType("Navigation");
        });
      };
      oInnerTable.attachUpdateFinished(fnMarkNav);
      fnMarkNav();

      oInnerTable.detachItemPress(this._onRowPress, this);
      oInnerTable.attachItemPress(this._onRowPress, this);

      oInnerTable.detachSelectionChange(this._onSelectionChange, this);
      oInnerTable.attachSelectionChange(this._onSelectionChange, this);
      oInnerTable.detachUpdateFinished(this._syncSelectionCount, this);
      oInnerTable.attachUpdateFinished(this._syncSelectionCount, this);
    },

    onBeforeRebindPOs: function (oEvent) {
      var mParams = oEvent.getParameter("bindingParams");
      mParams.parameters = mParams.parameters || {};
      // Header fields (as used in your views)
      mParams.parameters.select = "po_id,po_date,currency,total_amount,status";
      mParams.sorter = [ new Sorter("po_date", true) ];
    },

    _onRowPress: function (oEv) {
      var oCtx = oEv.getParameter("listItem").getBindingContext();
      var oObj = oCtx && oCtx.getObject();

      var sPoId = oObj && oObj.po_id;
      if (!sPoId) {
        MessageToast.show("No PO ID on row.");
        return;
      }
      this._navToItemsDetail(sPoId);
    },

    _onSelectionChange: function () {
      this._syncSelectionCount();
    },

    _syncSelectionCount: function () {
      var oSmartTable = this.byId("stPO");
      if (!oSmartTable) return;
      var oInnerTable = oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      var iCount = aCtx ? aCtx.length : 0;
      this.getView().getModel("ui").setProperty("/selectedCount", iCount);

      if (iCount === 1) {
        this._oSelectedPOCtx = aCtx[0];
        var oObj = aCtx[0].getObject();
        this._sSelectedPOId = oObj && oObj.po_id;
      } else {
        this._oSelectedPOCtx = null;
        this._sSelectedPOId = null;
      }
    },

    /* -------- Edit / Save / Cancel / Return / Invoice -------- */

    onEdit: function () {
      if (!this._oSelectedPOCtx || !this._sSelectedPOId) {
        return MessageToast.show("Please select exactly one order to edit.");
      }
      var oModel = this.getView().getModel();
      var sPOPath = this._oSelectedPOCtx.getPath(); // e.g., "/PurchaseOrders(guid'...')"
      var that = this;

      this.getView().setBusy(true);

      // 1) Read PO Header (use correct casing)
      oModel.read(sPOPath, {
        urlParameters: { "$select": "po_id,po_date,currency,total_amount,status" },
        success: function (oHeaderData) {

          // 2) Read items via NAVIGATION (avoid guessing entity set names!)
          // NOTE: 'toto_Items' is your nav property from header to items (adjust if different).
          var sNavPath = sPOPath + "/toto_Items";
          oModel.read(sNavPath, {
            // These are the lowercase fields you use in your Item views
            urlParameters: {
              "$select": "item_id,po_id,product_id,prod_name,category,brand,currency,qty,uom,unit_price,amount,status"
            },
            success: function (oItemsData) {
              var aItems = (oItemsData && oItemsData.results) || [];
              that.getView().getModel("edit").setData({
                header: {
                  po_id       : oHeaderData.po_id,
                  po_date     : oHeaderData.po_date,
                  currency    : oHeaderData.currency,
                  total_amount: oHeaderData.total_amount,
                  status      : oHeaderData.status
                },
                items: aItems.map(function (it) {
                  return {
                    item_id   : it.item_id,
                    po_id     : it.po_id,
                    product_id: it.product_id,

                    prod_name : it.prod_name,
                    category  : it.category,
                    brand     : it.brand,

                    currency  : it.currency,
                    qty       : parseFloat(it.qty || 0),
                    uom       : it.uom,
                    unit_price: parseFloat(it.unit_price || 0),
                    amount    : parseFloat(it.amount || 0),
                    status    : it.status
                  };
                })
              });
              that._openEditDialog();
              that.getView().setBusy(false);
            },
            error: function (e) {
              that.getView().setBusy(false);
              that._error("Failed to load items (nav read)", e);
            }
          });

        },
        error: function (e) {
          that.getView().setBusy(false);
          that._error("Failed to load order header", e);
        }
      });
    },

    _openEditDialog: function () {
      var oView = this.getView();
      if (!this._pEditDialog) {
        this._pEditDialog = Fragment.load({
          id: oView.getId(),
          name: "project1.view.POEdit",
          controller: this
        }).then(function (oDialog) {
          oView.addDependent(oDialog);
          return oDialog;
        });
      }
      this._pEditDialog.then(function (oDialog) { oDialog.open(); });
    },

    onQtyLiveChange: function (oEvent) {
      var oInput = oEvent.getSource();
      var sVal = oEvent.getParameter("value");
      var qty = parseFloat(sVal);
      if (isNaN(qty) || qty < 0) {
        qty = 0; oInput.setValue("0");
      }
      var oCtx = oInput.getBindingContext("edit");
      if (!oCtx) return;

      var oEditModel = this.getView().getModel("edit");
      var sItemPath = oCtx.getPath();
      var unitPrice = parseFloat(oEditModel.getProperty(sItemPath + "/unit_price")) || 0;

      var amount = +(qty * unitPrice).toFixed(2);
      oEditModel.setProperty(sItemPath + "/qty", qty);
      oEditModel.setProperty(sItemPath + "/amount", amount);

      var aItems = oEditModel.getProperty("/items") || [];
      var sum = aItems.reduce(function (acc, it) { return acc + (parseFloat(it.amount) || 0); }, 0);
      oEditModel.setProperty("/header/total_amount", +(sum.toFixed(2)));
    },

    _getDecimalScale: function (sEntitySet, sPropName) {
      var oModel = this.getView().getModel();
      var oMeta = oModel.getMetaModel();
      var oES   = oMeta.getODataEntitySet(sEntitySet);
      var oET   = oES && oMeta.getODataEntityType(oES.entityType);
      if (!oET) return 0;
      var oProp = oMeta.getODataProperty(oET, sPropName);
      var sScale = oProp && oProp.scale;
      var iScale = (sScale === "variable" || sScale == null) ? 0 : parseInt(sScale, 10);
      if (!isFinite(iScale)) iScale = 0;
      return iScale;
    },

    onSaveEdit: function () {
      var oView  = this.getView();
      var oModel = oView.getModel();
      var oEdit  = this.getView().getModel("edit").getData();

      if (!oEdit || !oEdit.header || !Array.isArray(oEdit.items)) {
        return MessageToast.show("Nothing to save.");
      }

      // The items entity set name (adjust to your metadata if needed)
      var sItemSet = "PurchaseOrderItems";
      var iQtyScale = this._getDecimalScale(sItemSet, "qty");
      var sGroupId = "poEdit", sChangeSetId = "poEditChangeSet";

      oModel.setUseBatch(true);
      oModel.setDeferredGroups([sGroupId]);
      oModel.setChangeGroups({ [sItemSet]: { groupId: sGroupId, changeSetId: sChangeSetId, single: false } });

      // Build key from metadata
      var oMeta = oModel.getMetaModel();
      var oES   = oMeta.getODataEntitySet(sItemSet);
      var oET   = oES && oMeta.getODataEntityType(oES.entityType);
      var aKeyRefs = (oET && oET.key && oET.key.propertyRef) ? oET.key.propertyRef.map(function (k){ return k.name; }) : [];

      function keyObjectForItem(it) { var o = {}; aKeyRefs.forEach(function (k) { o[k] = it[k]; }); return o; }

      oEdit.items.forEach(function (it) {
        var nQty = Number(it.qty); if (!isFinite(nQty)) nQty = 0;
        var sQty = iQtyScale > 0 ? nQty.toFixed(iQtyScale) : String(nQty);

        var sPath = "/" + oModel.createKey(sItemSet, keyObjectForItem(it));
        var oPayload = { qty: sQty };
        if (it.uom != null && it.uom !== "") oPayload.uom = it.uom;

        oModel.update(sPath, oPayload, { merge: true, eTag: "*", groupId: sGroupId, changeSetId: sChangeSetId });
      });

      oView.setBusy(true);
      oModel.submitChanges({
        groupId: sGroupId,
        success: function () {
          var oSTHeader = oView.byId("stPO");
          oSTHeader && oSTHeader.rebindTable && oSTHeader.rebindTable();
          oModel.refresh(true);
          MessageToast.show("Order updated.");
          oView.setBusy(false);
          this.onCloseEdit();
        }.bind(this),
        error: function (e) { this._error("Save failed", e); oView.setBusy(false); this.onCloseEdit(); }.bind(this)
      });
    },

    onCloseEdit: function () {
      if (this._pEditDialog) this._pEditDialog.then(function (oDlg) { oDlg.close(); });
    },

    onCancel: function () {
      var oSmartTable = this.byId("stPO");
      var oInnerTable = oSmartTable && oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      if (!aCtx || aCtx.length === 0) return MessageToast.show("Select an order to delete.");

      var that = this;
      MessageBox.confirm("This will delete the selected order(s) and their items. Continue?", {
        icon: MessageBox.Icon.Warning, title: "Confirm Deletion",
        actions: [MessageBox.Action.OK, MessageBox.Action.CANCEL],
        onClose: function (sAction) { if (sAction === MessageBox.Action.OK) that._deleteSelectedOrders(aCtx); }
      });
    },

    _deleteSelectedOrders: function (aContexts) {
      var oView  = this.getView();
      var oModel = oView.getModel();
      oView.setBusy(true);
      oModel.setUseBatch(true);

      var sHeaderSet = this.byId("stPO") && this.byId("stPO").getEntitySet() || "PurchaseOrders";
      var sGroupId = "poDeletes";
      oModel.setDeferredGroups([sGroupId]);

      aContexts.forEach(function (oCtx) {
        var oObj = oCtx.getObject();
        var oKeyObj = this._buildKeyFromMeta(sHeaderSet, oObj);
        var sPath = "/" + oModel.createKey(sHeaderSet, oKeyObj);
        oModel.remove(sPath, { groupId: sGroupId, refreshAfterChange: false });
      }.bind(this));

      oModel.submitChanges({
        groupId: sGroupId,
        success: function () {
          MessageToast.show("Order(s) deleted");
          var oSTHeader = oView.byId("stPO");
          oSTHeader && oSTHeader.rebindTable && oSTHeader.rebindTable();
          var oInnerTable = oSTHeader && oSTHeader.getTable();
          if (oInnerTable && oInnerTable.removeSelections) oInnerTable.removeSelections(true);
          oView.getModel("ui").setProperty("/selectedCount", 0);
          this._sSelectedPOId  = null; this._oSelectedPOCtx = null;
          oView.setBusy(false);
        }.bind(this),
        error: function (e) { this._error("Delete failed", e); oView.setBusy(false); }.bind(this)
      });
    },

    onReturn: function () {
      var oSmartTable = this.byId("stPO");
      var oInnerTable = oSmartTable && oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      if (!aCtx || aCtx.length !== 1) return MessageToast.show("Select exactly one order to return.");

      var oPO = aCtx[0].getObject();
      if (!oPO || !oPO.po_id) return MessageToast.show("Missing PO ID.");

      var oModel = this.getView().getModel();
      var that   = this;
      this.getView().setBusy(true);

      // Read items via NAV to avoid entity set confusion
      var sPOPath = aCtx[0].getPath();
      oModel.read(sPOPath + "/toto_Items", {
        urlParameters: { "$select": "item_id,po_id,product_id,qty,uom,unit_price,amount,currency" },
        success: function (oData) {
          var aReturnRows = (oData.results || []).map(function (it) {
            return {
              po_id: it.po_id, item_id: it.item_id, product_id: it.product_id, qty: it.qty,
              uom: it.uom, unit_price: it.unit_price, amount: it.amount, currency: it.currency, status: "Pending Approval"
            };
          });
          var oReturns = that.getOwnerComponent().getModel("returns");
          var aExisting = oReturns.getProperty("/items") || [];
          oReturns.setProperty("/items", aExisting.concat(aReturnRows));
          that.getView().setBusy(false);
          MessageToast.show("Added " + aReturnRows.length + " item(s) to Return Requests.");
        },
        error: function (e) { that.getView().setBusy(false); that._error("Failed to load items for return", e); }
      });
    },

    onGetInvoice: function () {
      var oSmartTable = this.byId("stPO");
      var oInnerTable = oSmartTable && oSmartTable.getTable();
      var aCtx = oInnerTable && oInnerTable.getSelectedContexts ? oInnerTable.getSelectedContexts() : [];
      if (!aCtx || aCtx.length !== 1) return MessageToast.show("Select exactly one order to get invoice.");
      var oPO = aCtx[0].getObject();
      if (!oPO || !oPO.po_id) return MessageToast.show("Missing PO ID.");

      var oModel = this.getView().getModel();
      var sUrl = oModel.sServiceUrl + "/GetInvoicePdf(PoId=guid'" + oPO.po_id + "')/$value";
      try { sap.m.URLHelper.redirect(sUrl, true); }
      catch (e) { MessageBox.information("Invoice download endpoint not available."); }
    },

    _resolveItemSetName: function () {
      // Kept for compatibility, but no longer used in reads (we read via nav).
      var oModel = this.getView().getModel();
      return oModel.metadataLoaded().then(function () {
        var oMeta = oModel.getMetaModel();
        var oContainer = oMeta.getODataEntityContainer();
        var aSets = (oContainer && oContainer.entitySet) || [];
        var oCandidate = aSets.find(function (es) {
          var oET = oMeta.getODataEntityType(es.entityType);
          if (!oET) return false;
          var looksLikeItem = /purchaseorderitem/i.test(oET.name) || /item/i.test(oET.name);
          var hasItemId = (oET.property || []).some(function (p) { return p.name.toLowerCase() === "item_id"; });
          return looksLikeItem || hasItemId;
        });
        if (!oCandidate) throw new Error("Could not find Item EntitySet in $metadata.");
        return oCandidate.name;
      });
    },

    _buildKeyFromMeta: function (sEntitySet, oDataObj) {
      var oModel = this.getView().getModel();
      var oMeta = oModel.getMetaModel();
      var oES   = oMeta.getODataEntitySet(sEntitySet);
      var oET   = oES && oMeta.getODataEntityType(oES.entityType);
      var aKeyRefs = (oET && oET.key && oET.key.propertyRef) ? oET.key.propertyRef : [];
      var oKey = {};
      aKeyRefs.forEach(function (kref) { oKey[kref.name] = oDataObj[kref.name]; });
      return oKey;
    },

    _error: function (msg, e) {
      // eslint-disable-next-line no-console
      console.error(msg, e);
      MessageBox.error(msg);
    },

    _navToItemsDetail: function (sPoId) {
      var oComponent = this.getOwnerComponent();
      var oRouter    = sap.ui.core.UIComponent.getRouterFor(this);
      var oHelper    = oComponent.getHelper && oComponent.getHelper();
      var sLayout    = oHelper ? oHelper.getNextUIState(1).layout : "TwoColumnsMidExpanded";

      var bFclPresent = !!(oComponent.getFcl && oComponent.getFcl());
      // console.log("[Orders] FCL present?", bFclPresent);

      if (!bFclPresent) {
        oRouter.navTo("Orders");
        setTimeout(function () {
          oRouter.navTo("OrderDetails", {
            poId: encodeURIComponent(sPoId),
            layout: sLayout
          });
        }, 0);
        return;
      }

      oRouter.navTo("OrderDetails", {
        poId: encodeURIComponent(sPoId),
        layout: sLayout
      });
    }
  });
});