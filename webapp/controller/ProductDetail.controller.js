sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageToast",
  "sap/m/MessageBox",
  "sap/ui/core/Fragment",
  "sap/ui/model/json/JSONModel"
], function (Controller, MessageToast, MessageBox, Fragment, JSONModel) {
  "use strict";

  function to2(raw) {
    if (raw == null || raw === "") return "0.00";
    var s = String(raw).trim().replace(/[^0-9.,-]/g, "");
    if (s.indexOf(".") !== -1 && s.indexOf(",") !== -1) s = s.replace(/,/g, "");
    else if (s.indexOf(",") !== -1) s = s.replace(",", ".");
    var n = Number(s);
    if (!isFinite(n)) n = 0;
    return n.toFixed(2);
  }

  return Controller.extend("project1.controller.ProductDetail", {

    onInit: function () {
      this._oRouter = sap.ui.core.UIComponent.getRouterFor(this);
      var r = this._oRouter.getRoute("ProductDetails") || this._oRouter.getRoute("ProductDetail");
      if (r) r.attachPatternMatched(this._onMatched, this);
    },

    _onMatched: function (oEvent) {
      var args = oEvent.getParameter("arguments") || {};
      var sId  = args.ProductId;
      if (!sId) { return; }

      this._currentId = sId; // keep for full-screen toggle re-nav

      var oModel = this.getView().getModel(); // OData V2
      var sPath;
      try {
        sPath = oModel.createKey("/ProductCatalog", { ProductId: sId });
      } catch (e) {
        sPath = "/ProductCatalog('" + String(sId).replace(/'/g, "''") + "')";
      }

      this.getView().bindElement({
        path: sPath,
        events: {
          dataReceived: function (oEv) {
            var data = oEv.getParameter("data");
            if (!data) { MessageToast.show("Product not found."); }
          }
        }
      });

      // Sync the Full Screen button icon with current layout
      this._syncFullScreenIcon();
    },

    /* ===========================
       Top-right buttons handlers
       =========================== */

    onToggleFullScreen: function () {
      if (!this._currentId) { return; }

      var sCur = this._getFclLayout() || "";  // current layout from "fcl" model
      var sNext = (sCur === "MidColumnFullScreen") ? "TwoColumnsMidExpanded" : "MidColumnFullScreen";

      // Re-nav to same detail route with new layout (FCL-friendly)
      this._oRouter.navTo("ProductDetails", {
        ProductId: this._currentId,
        layout: sNext
      });

      // Reflect new icon immediately (router will also update layout model)
      this._setFullScreenIcon(sNext);
    },

    onClose: function () {
      // Close mid column → go back to begin column list
      this._oRouter.navTo("Routeproductview");
    },

    /* ===========================
       Helpers for FCL + icon sync
       =========================== */

    _getFclModel: function () {
      // Access the wrapper FlexibleContainer view and its "fcl" model
      var comp = sap.ui.core.Component.getOwnerComponentFor(this.getView());
      var flexView = comp && comp.byId && comp.byId("FlexibleContainer");
      return flexView && flexView.getModel && flexView.getModel("fcl");
    },

    _getFclLayout: function () {
      var m = this._getFclModel();
      return m && m.getProperty("/layout");
    },

    _syncFullScreenIcon: function () {
      var s = this._getFclLayout();
      this._setFullScreenIcon(s);
    },

    _setFullScreenIcon: function (sLayout) {
      var oBtn = this.byId("btnFullScreen");
      if (!oBtn) return;

      var bIsFS = (sLayout === "MidColumnFullScreen");
      oBtn.setIcon(bIsFS ? "sap-icon://exit-full-screen" : "sap-icon://full-screen");
      oBtn.setTooltip(bIsFS ? "Exit full screen" : "Full screen");
    },

    /* ===== footer handlers below (keep your existing ones) ===== */

    onAddToCartFromDetail: async function () {
      try {
        var oBind = this.getView().getElementBinding();
        var oCtx  = oBind && oBind.getBoundContext();
        var row   = oCtx && oCtx.getObject();
        if (!row) { MessageToast.show("No product loaded"); return; }

        var oModel = this.getView().getModel();

        // Reuse cart property map from products controller if available
        var pv = this._findController("project1.controller.productview");
        var prop = pv ? (await pv._getCartPropMap()) : {
          ProductId:"ProductId", ProdName:"ProdName", Category:"Category",
          Brand:"Brand", Uom:"Uom", UnitPrice:"UnitPrice", Qty:"Qty",
          Amount:"Amount", Currency:"Currency"
        };

        var payload = {};
        payload[prop.ProductId] = row.ProductId || row.ProductID || row.Id;
        payload[prop.ProdName]  = row.Name || "";
        payload[prop.Category]  = row.Category || "";
        payload[prop.Brand]     = row.Brand || "";
        payload[prop.Uom]       = (row.Uom || "EA").substring(0,3).toUpperCase();
        payload[prop.UnitPrice] = to2(row.Price);
        payload[prop.Qty]       = "1";
        payload[prop.Amount]    = to2(row.Price);
        payload[prop.Currency]  = (row.Currency || "INR").substring(0,3).toUpperCase();

        await new Promise((res, rej) => oModel.create("/CartItems", payload, { success: res, error: rej }));
        MessageToast.show("Item added to cart");
      } catch (e) {
        MessageBox.error((e && (e.message || e.responseText)) || "Add to cart failed");
      }
    },

    onCreateOrderFromDetail: function () {
      var oBind = this.getView().getElementBinding();
      var oCtx  = oBind && oBind.getBoundContext();
      if (!oCtx) { MessageToast.show("No product loaded"); return; }

      var pv = this._findController("project1.controller.productview");
      if (pv && pv._openOrderDialog) {
        pv._openOrderDialog(oCtx);
        return;
      }
      this._openOrderDialogLocal(oCtx);
    },

    _openOrderDialogLocal: async function (oProductCtx) {
      var oProd = oProductCtx.getObject() || {};
      var dlgData = {
        currency    : (oProd.Currency || "INR"),
        product_id  : oProd.ProductId || oProd.ProductID || oProd.Id || "",
        product_name: oProd.Name || "",
        category    : oProd.Category || "",
        brand       : oProd.Brand || "",
        uom         : oProd.Uom || "EA",
        unit_price  : to2(oProd.Price || "0.00"),
        qty         : 1,
        amount      : to2(oProd.Price || "0.00")
      };

      if (!this._oPOFragment) {
        this._oPOFragment = await Fragment.load({
          id: this.getView().getId(),
          name: "project1.view.CreatePO",
          controller: this
        });
        this.getView().addDependent(this._oPOFragment);
      }
      this._oDlgModel = new JSONModel(dlgData);
      this._oPOFragment.setModel(this._oDlgModel, "dlg");
      this._oPOFragment.open();
    },

    onDlgQtyChange: function (oEvent) {
      if (!this._oDlgModel) return;
      var val = oEvent.getParameter("value");
      var intNum = Math.max(0, parseInt(val, 10) || 0);
      this._oDlgModel.setProperty("/qty", intNum);
      var unit = Number(this._oDlgModel.getProperty("/unit_price")) || 0;
      this._oDlgModel.setProperty("/amount", (intNum * unit).toFixed(2));
    },

    onDlgCancel: function () {
      if (this._oPOFragment) this._oPOFragment.close();
    },

    _findController: function (sCtrlName) {
      var comp = sap.ui.core.Component.getOwnerComponentFor(this.getView());
      if (!comp) { return null; }
      var a = comp.getRootControl().findAggregatedObjects(true, function (o){
        try {
          return o.getController && o.getController().getMetadata().getName() === sCtrlName;
        } catch(e){ return false; }
      });
      return (a && a.length) ? a[0].getController() : null;
    }
  });
});