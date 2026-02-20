sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/core/UIComponent",
  "sap/f/LayoutType",
  "sap/m/MessageBox",
  "sap/m/MessageToast"
], function (Controller, UIComponent, LayoutType, MessageBox, MessageToast) {
  "use strict";

  return Controller.extend("project1.controller.OrderDetails", {

    onInit: function () {
      var oRouter = UIComponent.getRouterFor(this);
      oRouter.getRoute("OrderDetails").attachPatternMatched(this._onRouteMatched, this);
    },

    _onRouteMatched: function (ev) {
      var sPoId = decodeURIComponent(ev.getParameter("arguments").poId);
      var oModel = this.getView().getModel(); // ODataModel V2

      // Wait for metadata, then bind the header and expand items
      oModel.metadataLoaded().then(function () {
        try {
          // IMPORTANT: use the EXACT key property name from your service (po_id)
          var sPath = "/" + oModel.createKey("PurchaseOrders", { po_id: sPoId });

          this.getView().bindElement({
            path: sPath,
            parameters: { expand: "toto_Items" } // nav prop to items
          });
        } catch (e) {
          // eslint-disable-next-line no-console
          console.error("[OrderDetails] createKey failed:", e);
          MessageBox.error("Unable to bind Order Details. Check entity set name or keys.");
        }
      }.bind(this)).catch(function (e) {
        // eslint-disable-next-line no-console
        console.error("[OrderDetails] metadata load failed:", e);
        MessageBox.error("Metadata not loaded for OData V2 model.");
      });
    },

    // ================= SmartTable (Middle column) =================

    onItemsSmartTableInitialised: function (oEvent) {
      var oSmartTable = oEvent.getSource();
      var oInnerTable = oSmartTable.getTable();
      if (!oInnerTable || !oInnerTable.isA("sap.m.Table")) return;

      // Multi-select & show chevrons
      oInnerTable.setMode("MultiSelect");

      var fnMarkNav = function () {
        (oInnerTable.getItems() || []).forEach(function (item) {
          if (item.setType) item.setType("Navigation");
        });
      };
      oInnerTable.attachUpdateFinished(fnMarkNav);
      fnMarkNav();

      // Navigate to end column (item detail) on item press
      oInnerTable.detachItemPress(this._onItemRowPress, this);
      oInnerTable.attachItemPress(this._onItemRowPress, this);
    },

    _onItemRowPress: function (oEv) {
      var oLI  = oEv.getParameter("listItem");
      var oCtx = oLI && oLI.getBindingContext();
      if (!oCtx) return;

      var oItem  = oCtx.getObject();
      var sItemId = oItem && oItem.item_id;
      var sPoId   = oItem && oItem.po_id;

      if (!sPoId || !sItemId) {
        MessageToast.show("Item key is incomplete.");
        return;
      }

      this._navToItemDetail(sPoId, sItemId);
    },

    _navToItemDetail: function (sPoId, sItemId) {
      var oComponent = this.getOwnerComponent();
      var oRouter    = UIComponent.getRouterFor(this);

      // If you have a Helper that returns next UI state for FCL
      var oHelper  = oComponent.getHelper && oComponent.getHelper();
      var sLayout3 = oHelper ? oHelper.getNextUIState(2).layout : "ThreeColumnsEndExpanded";

      oRouter.navTo("OrderItemDetails", {
        poId: encodeURIComponent(sPoId),
        itemId: encodeURIComponent(sItemId),
        layout: sLayout3
      }, true /* replace history */);
    },

    // ===================== FCL helpers & actions =====================

    /**
     * Find the FlexibleColumnLayout hosting this page.
     * Prefers OwnerComponent.byId("fcl"). Falls back to walking up the control tree.
     */
    _getFcl: function () {
      // Try via OwnerComponent id (recommended)
      var oComp = this.getOwnerComponent && this.getOwnerComponent();
      var oFcl = oComp && oComp.byId && oComp.byId("fcl");
      if (oFcl && oFcl.isA && oFcl.isA("sap.f.FlexibleColumnLayout")) return oFcl;

      // Fallback: climb up from the view to find an FCL ancestor
      var o = this.getView();
      while (o && !(o.isA && o.isA("sap.f.FlexibleColumnLayout"))) {
        o = o.getParent && o.getParent();
      }
      return o || null;
    },

    /**
     * Expand this (mid) column to full screen in FCL.
     * If you actually show OrderDetails in the END column, change to EndColumnFullScreen.
     */
    onExpandPress: function () {
      var oFcl = this._getFcl();
      if (!oFcl) { 
        MessageToast.show("FlexibleColumnLayout not found.");
        return; 
      }

      // Toggle between full screen and two-columns mid expanded for better UX
      var cur = oFcl.getLayout && oFcl.getLayout();
      if (cur === LayoutType.MidColumnFullScreen) {
        oFcl.setLayout(LayoutType.TwoColumnsMidExpanded);
      } else {
        oFcl.setLayout(LayoutType.MidColumnFullScreen);
      }
    },

    /**
     * Close this detail and navigate back to Orders.
     * Choose OneColumn (back to list only) or TwoColumnsBeginExpanded as preferred.
     */
    onClosePress: function () {
      var oFcl = this._getFcl();
      if (oFcl && oFcl.setLayout) {
        // Back to master-only. If you prefer keeping 2 columns, use TwoColumnsBeginExpanded.
        oFcl.setLayout(LayoutType.OneColumn);
      }

      var oRouter = UIComponent.getRouterFor(this);
      if (oRouter) {
        // Replace "Orders" with the exact master route name in your manifest
        oRouter.navTo("Orders", {}, true /* replace history */);
      }
    }

  });
});