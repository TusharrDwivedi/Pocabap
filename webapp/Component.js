sap.ui.define([
  "sap/ui/core/UIComponent",
  "sap/ui/model/json/JSONModel",
  "project1/model/models",
  "sap/f/FlexibleColumnLayoutSemanticHelper",
  "sap/base/Log"
], function (UIComponent, JSONModel, models, SemanticHelper, Log) {
  "use strict";

  const CART_KEY = "cart_v1";
  function loadCart() {
    try {
      const s = window.localStorage.getItem(CART_KEY);
      const o = s ? JSON.parse(s) : null;
      return (o && Array.isArray(o.items)) ? o : { items: [] };
    } catch (e) { return { items: [] }; }
  }
  function saveCart(o) {
    try { window.localStorage.setItem(CART_KEY, JSON.stringify(o || { items: [] })); } catch (e) {}
  }

  return UIComponent.extend("project1.Component", {
    metadata: {
      manifest: "json",
      interfaces: ["sap.ui.core.IAsyncContentCreation"]
    },

    init: function () {
      UIComponent.prototype.init.apply(this, arguments);

      this.setModel(models.createDeviceModel(), "device");

      const oCart = new JSONModel(loadCart());
      this.setModel(oCart, "cart");
      oCart.attachPropertyChange(() => saveCart(oCart.getData()));
      oCart.attachRequestCompleted(() => saveCart(oCart.getData()));

      const oRoot = this.getAggregation("rootControl");
      if (oRoot && !oRoot.hasStyleClass("sapUiSizeCompact")) {
        oRoot.addStyleClass("sapUiSizeCompact");
      }

      this.getRouter().initialize();
    },

    /** Find the active FCL instance inside the current app page (FlexibleContainer). */
    getFcl: function () {
      const oRoot = this.getRootControl(); // App.view (ToolPage)
      if (!oRoot) { return null; }
      // The FCL lives inside the FlexibleContainer view's Page
      // When routed, its ID will be: "<containerId>--fcl". We can search the current page content.
      try {
        const oApp = oRoot.byId("app"); // sap.m.App
        if (!oApp) { return null; }
        const oPage = oApp.getCurrentPage && oApp.getCurrentPage();
        if (!oPage) { return null; }
        // Look for the FCL under this page
        var oFcl = oPage.byId && oPage.byId("fcl");
        if (!oFcl) {
          // fallback: deep search
          oPage.findAggregatedObjects(true, function (c) {
            if (!oFcl && c.isA && c.isA("sap.f.FlexibleColumnLayout")) {
              oFcl = c;
            }
          });
        }
        return oFcl || null;
      } catch (e) {
        return null;
      }
    },

    getHelper: function () {
      const oFcl = this.getFcl();
      if (!oFcl) {
        Log.warning("FCL not available yet");
        return null;
      }
      return SemanticHelper.getInstanceFor(oFcl, {
        defaultTwoColumnLayoutType: "TwoColumnsMidExpanded",
        defaultThreeColumnLayoutType: "ThreeColumnsMidExpanded",
        initialColumnsCount: 1
      });
    }
  });
});