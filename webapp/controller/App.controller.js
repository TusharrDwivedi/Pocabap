sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/m/MessageToast"
], function (Controller, MessageToast) {
  "use strict";

  return Controller.extend("project1.controller.App", {

    onNavBack: function () {
      // Prefer router back logic; fallback to browser history                                                                                                                                                                                                     
      var oHistory = sap.ui.core.routing.History.getInstance();
      var sPrevHash = oHistory.getPreviousHash();
      if (sPrevHash !== undefined) {
        window.history.go(-1);
      } else {
        var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
        oRouter.navTo("home", {}, true /* replace */);
      }
    },

    onToggleSideNav: function () {
      var oToolPage = this.byId("toolPage");
      if (oToolPage) {
        oToolPage.setSideExpanded(!oToolPage.getSideExpanded());
      }
    },

    onSideItemSelect: function (oEvent) {
      var sKey = oEvent.getParameter("item").getKey();
      var oRouter = sap.ui.core.UIComponent.getRouterFor(this);

      // Flat keys mapped to your routes
      switch (sKey) {
        case "products":
          oRouter.navTo("Routeproductview"); // Product Catalog
          break;
        case "orders":
          oRouter.navTo("Orders");           // My Orders
          break;
        case "cart":
          oRouter.navTo("cart");             // Cart
          break;
        case "returns":
          oRouter.navTo("Returns");          // Returns
          break;
           case "goodsissue":oRouter.navTo("GoodsIssue"); break;
        default:
          MessageToast.show("Unknown navigation: " + sKey);
      }
    },

    onToggleTheme: function () {
      var sCurrent = sap.ui.getCore().getConfiguration().getTheme() || "";
      var sNext = sCurrent.toLowerCase().includes("dark")
        ? "sap_horizon"        // switch to light
        : "sap_horizon_dark";  // switch to dark

      try {
        sap.ui.getCore().applyTheme(sNext);
        MessageToast.show("Theme switched to: " + sNext);
      } catch (e) {
        MessageToast.show("Theme switch failed.");
        // eslint-disable-next-line no-console
        console.error(e);
      }
    }

  });
});