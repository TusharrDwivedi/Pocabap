sap.ui.define([
  "sap/ui/core/mvc/Controller",
  "sap/ui/model/json/JSONModel",
  "sap/f/FlexibleColumnLayoutSemanticHelper",
  "sap/base/Log"
], function (Controller, JSONModel, SemanticHelper, Log) {
  "use strict";

  return Controller.extend("project1.controller.FlexibleContainer", {
onInit: function () {
  var oFclModel = new JSONModel({ layout: "OneColumn" });
  this.getView().setModel(oFclModel, "fcl");

  var oRouter = sap.ui.core.UIComponent.getRouterFor(this);
  ["Orders", "OrderDetails", "OrderItemDetails", "Routeproductview", "ProductDetails"]
    .forEach(function (sRoute) {
      var r = oRouter.getRoute(sRoute);
      if (r) r.attachPatternMatched(this._onAnyRouteMatched, this);
    }.bind(this));
},

_onAnyRouteMatched: function (oEvent) {
  var sRoute  = oEvent.getParameter("name");
  var mArgs   = oEvent.getParameter("arguments") || {};
  var sLayout = mArgs.layout;
  var oFcl    = this.byId("fcl");

  if (!sLayout) {
    var oHelper = SemanticHelper.getInstanceFor(oFcl, {
      defaultTwoColumnLayoutType: "TwoColumnsMidExpanded",
      defaultThreeColumnLayoutType: "ThreeColumnsMidExpanded",
      initialColumnsCount: 1
    });

    // depth: Products=0, ProductDetails=1, Orders=0, OrderDetails=1, OrderItemDetails=2
    var iLevel = (sRoute === "Routeproductview" || sRoute === "Orders") ? 0 :
                 (sRoute === "ProductDetails" || sRoute === "OrderDetails") ? 1 : 2;
    sLayout = oHelper.getNextUIState(iLevel).layout;
  }

  this.getView().getModel("fcl").setProperty("/layout", sLayout);


      // Optional: log to verify
      Log.info("[FCL] Route:", sRoute, "→ layout:", sLayout);
    }
  });
});